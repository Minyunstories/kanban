import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { dueState } from '../lib/dates'
import { LabelsDialog } from './LabelsDialog'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { KanbanSnapshot } from '../app/useKanban'
import { CardSheet } from '../card/CardSheet'
import { rememberBoard } from '../lib/recent'
import { PRIORITY_LABEL, type Board, type Card, type List } from '../model/types'
import { getRecord } from '../storage/db'
import { copyBoard, createList, deleteBoard, moveCard, moveList, updateBoard } from '../storage/records'
import { CopyBoardDialog } from './CopyBoardDialog'
import { ImportDialog, importSummary } from './ImportDialog'
import { useBoardStyle } from '../ui/background'
import { ConfirmDialog } from '../ui/Dialogs'
import { Icon } from '../ui/Icon'
import { Menu } from '../ui/Menu'
import { NEW_CARD_EVENT, useKeys } from '../ui/useKeys'
import { offerUndo, undoable } from '../ui/undo'
import { beforeIdAt, useDrag } from '../ui/useDrag'
import { ArchiveDialog } from './ArchiveDialog'
import { BoardDialog } from './BoardDialog'
import { CardTile } from './CardTile'
import { ListColumn } from './ListColumn'
import './board.css'

interface CardTarget {
  listId: string
  beforeId: string | null
}

interface ListTarget {
  beforeId: string | null
}

interface Filter {
  query: string
  labels: string[]
  priorities: number[]
  late: boolean
}

const NO_FILTER: Filter = { query: '', labels: [], priorities: [], late: false }

function matches(card: Card, filter: Filter): boolean {
  if (filter.labels.length && !filter.labels.some((id) => card.labels?.includes(id))) return false
  if (filter.priorities.length && !filter.priorities.includes(card.priority ?? 0)) return false
  if (filter.late && !(card.due && ['late', 'today'].includes(dueState(card.due, card.done)))) return false
  if (!filter.query) return true
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean)
  const text = `${card.title} ${card.text ?? ''} ${(card.checklist ?? []).map((i) => i.text).join(' ')}`.toLowerCase()
  return words.every((w) => text.includes(w))
}

export function BoardPage({ data }: { data: KanbanSnapshot }) {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const board = data.boards.find((b) => b.id === id)
  const scroller = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [editing, setEditing] = useState(false)
  const [archive, setArchive] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const query = filter.query
  const setQuery = (value: string) => setFilter((f) => ({ ...f, query: value }))
  const [filterMenu, setFilterMenu] = useState<HTMLElement | null>(null)
  const [editLabels, setEditLabels] = useState(false)
  const [copying, setCopying] = useState(false)
  const [importing, setImporting] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [addingList, setAddingList] = useState(false)

  useEffect(() => {
    if (board) rememberBoard(board.id)
  }, [board?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // The tab shows the board's name.
  useEffect(() => {
    if (!board) return
    document.title = `${board.name} · Kanban`
    return () => {
      document.title = 'Kanban'
    }
  }, [board?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  const lists = useMemo(() => data.lists.filter((l) => l.boardId === id), [data.lists, id])
  const cards = useMemo(() => data.cards.filter((c) => c.boardId === id && !c.archived), [data.cards, id])
  const archivedCount = useMemo(() => data.cards.filter((c) => c.boardId === id && c.archived).length, [data.cards, id])
  const cardsOf = useCallback((listId: string) => cards.filter((c) => c.listId === listId), [cards])

  const openCardId = params.get('karte')
  const openCard = (card: Card) => setParams({ karte: card.id })
  const closeCard = useCallback(() => {
    // Back where the card was opened from: the browser's (and the phone's) back button closes it too.
    if (window.history.state?.idx > 0) navigate(-1)
    else setParams({}, { replace: true })
  }, [navigate, setParams])

  const findCardTarget = useCallback((x: number, y: number, draggedId: string): CardTarget | null => {
    const columns = [...document.querySelectorAll<HTMLElement>('[data-list]')]
    const column = columns.find((el) => {
      const rect = el.getBoundingClientRect()
      return x >= rect.left && x <= rect.right
    })
    if (!column) return null
    const items = [...column.querySelectorAll<HTMLElement>('[data-card]')].filter((el) => el.dataset.card !== draggedId)
    return { listId: column.dataset.list!, beforeId: beforeIdAt(items, y, 'y', 'card') }
  }, [])

  const cardDrag = useDrag<CardTarget>({
    findTarget: findCardTarget,
    scroller,
    onDrop: (cardId, target) => {
      const card = cards.find((c) => c.id === cardId)
      const list = lists.find((l) => l.id === target.listId)
      if (card && list) void moveCard(card, list, target.beforeId, cards)
    },
  })

  const findListTarget = useCallback((x: number, _y: number, draggedId: string): ListTarget | null => {
    const columns = [...document.querySelectorAll<HTMLElement>('[data-list]')].filter((el) => el.dataset.list !== draggedId)
    return { beforeId: beforeIdAt(columns, x, 'x', 'list') }
  }, [])

  const listDrag = useDrag<ListTarget>({
    findTarget: findListTarget,
    scroller,
    onDrop: (listId, target) => {
      const list = lists.find((l) => l.id === listId)
      if (list) void moveList(list, target.beforeId, lists)
    },
  })

  useKeys(
    {
      n: () => lists[0] && window.dispatchEvent(new CustomEvent(NEW_CARD_EVENT, { detail: lists.find((l) => !l.collapsed)?.id ?? lists[0].id })),
      l: () => setAddingList(true),
      '/': () => setSearchOpen(true),
      e: () => setEditing(true),
    },
    !!board && !openCardId,
  )

  if (!board) return <MissingBoard id={id} />

  const visible = (list: List) => cardsOf(list.id).filter((c) => matches(c, filter))
  const filtering = filter !== NO_FILTER && (!!filter.query || filter.labels.length > 0 || filter.priorities.length > 0 || filter.late)
  const toggleIn = <T,>(values: T[], value: T) => (values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
  const draggedCard = cardDrag.drag ? cards.find((c) => c.id === cardDrag.drag!.id) : undefined
  const draggedList = listDrag.drag ? lists.find((l) => l.id === listDrag.drag!.id) : undefined
  const shownCard = openCardId ? data.cards.find((c) => c.id === openCardId) : undefined

  return (
    <div className="board-page">
      <BoardBackdrop board={board} />
      <div className="board-bar">
        <Link to="/" className="icon-button board-bar-button" aria-label="Zur Übersicht" title="Zur Übersicht">
          <Icon name="arrowLeft" size={20} />
        </Link>
        <h1 className="board-title">
          <button type="button" className="board-title-button" onClick={() => setEditing(true)} title="Board bearbeiten">
            {board.name}
          </button>
        </h1>
        <button
          type="button"
          className={`icon-button board-bar-button star-toggle${board.starred ? ' on' : ''}`}
          aria-pressed={!!board.starred}
          aria-label={board.starred ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten'}
          title={board.starred ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten'}
          onClick={() => void updateBoard(board, { starred: board.starred ? undefined : true })}
        >
          <Icon name="star" size={19} />
        </button>
        <div className={`board-search${searchOpen || query ? ' open' : ''}`}>
          <button type="button" className="icon-button board-bar-button" aria-label="Karten filtern" title="Karten filtern" onClick={() => setSearchOpen(true)}>
            <Icon name="search" size={19} />
          </button>
          {(searchOpen || query) && (
            <input
              type="search"
              autoFocus
              value={query}
              placeholder="Karten filtern …"
              aria-label="Karten filtern"
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => !query && setSearchOpen(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setQuery('')
                  setSearchOpen(false)
                }
              }}
            />
          )}
        </div>
        <button
          type="button"
          className={`icon-button board-bar-button${filter.labels.length || filter.priorities.length || filter.late ? ' active' : ''}`}
          aria-label="Filter"
          title="Filter"
          onClick={(e) => setFilterMenu(e.currentTarget)}
        >
          <Icon name="filter" size={19} />
        </button>
        <button type="button" className="icon-button board-bar-button" aria-label="Board-Menü" title="Board-Menü" onClick={(e) => setMenu(e.currentTarget)}>
          <Icon name="more" size={20} />
        </button>
      </div>

      {board.template && (
        <div className="template-note">
          <Icon name="star" size={16} />
          Das ist eine Vorlage. Änderungen hier ändern die Vorlage.
          <button type="button" onClick={() => setCopying(true)}>
            Neues Board daraus
          </button>
        </div>
      )}
      <div className={`lists${cardDrag.drag || listDrag.drag ? ' is-dragging' : ''}`} ref={scroller}>
        {lists.map((list) => {
          const listTarget = listDrag.drag?.target
          const cardTarget = cardDrag.drag?.target?.listId === list.id ? cardDrag.drag.target : null
          return (
            <div key={list.id} className="list-slot">
              {listTarget && listTarget.beforeId === list.id && <div className="list-drop" aria-hidden="true" />}
              <ListColumn
                board={board}
                list={list}
                lists={lists}
                cards={visible(list)}
                allCards={cards}
                total={cardsOf(list.id).length}
                filtered={filtering}
                lifted={listDrag.drag?.id === list.id}
                draggedCardId={cardDrag.drag?.id ?? null}
                cardTarget={cardTarget}
                onHeadPointerDown={listDrag.start(list.id)}
                onCardPointerDown={(card) => cardDrag.start(card.id)}
                onOpenCard={(card) => {
                  if (!cardDrag.justDragged.current) openCard(card)
                }}
              />
            </div>
          )
        })}
        {listDrag.drag?.target?.beforeId === null && <div className="list-drop" aria-hidden="true" />}
        <div className="list-slot">
          {addingList ? (
            <AddList
              onAdd={(name) => void createList(board.id, name, data.lists)}
              onClose={() => setAddingList(false)}
              onAdded={() => requestAnimationFrame(() => scroller.current?.scrollTo({ left: scroller.current.scrollWidth, behavior: 'smooth' }))}
            />
          ) : (
            <button type="button" className="add-list" onClick={() => setAddingList(true)}>
              <Icon name="plus" size={18} />
              {lists.length ? 'Weitere Liste' : 'Liste hinzufügen'}
            </button>
          )}
        </div>
      </div>

      {cardDrag.drag && draggedCard && (
        <div className="drag-ghost" style={{ width: cardDrag.drag.width, transform: `translate(${cardDrag.drag.x - cardDrag.drag.dx}px, ${cardDrag.drag.y - cardDrag.drag.dy}px) rotate(3deg)` }} aria-hidden="true">
          <CardTile card={draggedCard} board={board} />
        </div>
      )}
      {listDrag.drag && draggedList && (
        <div
          className="drag-ghost list-ghost"
          style={{ width: listDrag.drag.width, height: Math.min(listDrag.drag.height, 420), transform: `translate(${listDrag.drag.x - listDrag.drag.dx}px, ${listDrag.drag.y - listDrag.drag.dy}px) rotate(2deg)` }}
          aria-hidden="true"
        >
          <div className="list-head">
            <span className="list-name">{draggedList.name}</span>
            <span className="list-count">{cardsOf(draggedList.id).length}</span>
          </div>
        </div>
      )}

      {filterMenu && (
        <Menu anchor={filterMenu} onClose={() => setFilterMenu(null)} items={filtering ? [{ icon: 'close', label: 'Filter zurücksetzen', onSelect: () => setFilter(NO_FILTER) }] : []}>
          <div className="filter-panel">
            <span className="prop-label">Labels</span>
            <div className="label-toggles">
              {(board.labels ?? []).map((label) => {
                const on = filter.labels.includes(label.id)
                return (
                  <button key={label.id} type="button" className={`label-toggle${on ? ' on' : ''}`} style={{ '--label': label.color } as CSSProperties} aria-pressed={on} onClick={() => setFilter((f) => ({ ...f, labels: toggleIn(f.labels, label.id) }))}>
                    {label.name || '\u00a0'}
                  </button>
                )
              })}
              {!board.labels?.length && <span className="muted small">Noch keine Labels.</span>}
            </div>
            <span className="prop-label">Priorität</span>
            <div className="label-toggles">
              {([1, 2, 3, 0] as const).map((p) => {
                const on = filter.priorities.includes(p)
                return (
                  <button key={p} type="button" className={`label-toggle prio-filter-${p}${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setFilter((f) => ({ ...f, priorities: toggleIn(f.priorities, p) }))}>
                    {p ? PRIORITY_LABEL[p] : 'Keine'}
                  </button>
                )
              })}
            </div>
            <label className="check-field">
              <input type="checkbox" checked={filter.late} onChange={(e) => setFilter((f) => ({ ...f, late: e.target.checked }))} />
              Nur überfällig oder heute fällig
            </label>
          </div>
        </Menu>
      )}
      {copying && (
        <CopyBoardDialog
          board={board}
          onCancel={() => setCopying(false)}
          onCopy={async (options) => {
            setCopying(false)
            const copy = await copyBoard(board, data, { ...options, groupId: board.template ? '' : undefined })
            navigate(`/board/${copy.id}`)
          }}
        />
      )}
      {importing && (
        <ImportDialog
          boards={data.boards}
          target={board}
          onCancel={() => setImporting(false)}
          onDone={(result) => {
            setImporting(false)
            offerUndo(importSummary(result), result.before)
          }}
        />
      )}
      {editLabels && <LabelsDialog board={board} onClose={() => setEditLabels(false)} />}
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { icon: 'palette', label: 'Name, Gruppe und Hintergrund', onSelect: () => setEditing(true) },
            { icon: 'plus', label: 'Liste hinzufügen', onSelect: () => setAddingList(true) },
            { icon: 'filter', label: 'Labels verwalten', onSelect: () => setEditLabels(true) },
            board.template
              ? { icon: 'plus', label: 'Neues Board aus Vorlage', onSelect: () => setCopying(true) }
              : { icon: 'board', label: 'Board kopieren …', onSelect: () => setCopying(true) },
            board.template
              ? { icon: 'restore', label: 'Keine Vorlage mehr', onSelect: () => void updateBoard(board, { template: undefined }) }
              : { icon: 'star', label: 'Zur Vorlage machen', onSelect: () => void updateBoard(board, { template: true, starred: undefined }) },
            { icon: 'archive', label: archivedCount ? `Archiv (${archivedCount})` : 'Archiv', onSelect: () => setArchive(true) },
            { icon: 'download', label: board.importKey ? 'Projektstand aktualisieren' : 'Projektstand importieren', onSelect: () => setImporting(true) },
            'line',
            { icon: 'trash', label: 'Board löschen', danger: true, onSelect: () => setDeleting(true) },
          ]}
        />
      )}
      {editing && (
        <BoardDialog
          board={board}
          groups={data.groups}
          onCancel={() => setEditing(false)}
          onSave={(values) => {
            void updateBoard(board, { name: values.name, groupId: values.groupId, color: values.color, pattern: values.pattern, image: values.image })
            setEditing(false)
          }}
        />
      )}
      {archive && <ArchiveDialog board={board} data={data} onOpen={(card) => openCard(card)} onClose={() => setArchive(false)} />}
      {deleting && (
        <ConfirmDialog
          message={`Board „${board.name}“ löschen?`}
          detail="Alle Listen, Karten und Bilder darauf werden gelöscht, auch auf deinen anderen Geräten. Direkt danach kannst du es noch rückgängig machen."
          confirmLabel="Board löschen"
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            const before = { boards: [board], lists: data.lists.filter((l) => l.boardId === board.id), cards: data.cards.filter((c) => c.boardId === board.id) }
            void undoable(`Board „${board.name}“ gelöscht`, before, () => deleteBoard(board, data)).then(() => navigate('/', { replace: true }))
          }}
        />
      )}
      {shownCard && <CardSheet card={shownCard} data={data} onClose={closeCard} />}
    </div>
  )
}

function AddList({ onAdd, onClose, onAdded }: { onAdd: (name: string) => void; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState('')
  return (
    <form
      className="add-list-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim()) return
        onAdd(name)
        setName('')
        onAdded()
      }}
    >
      <input
        type="text"
        autoFocus
        value={name}
        placeholder="Name der Liste"
        aria-label="Name der neuen Liste"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        onBlur={() => !name.trim() && onClose()}
      />
      <div className="add-actions">
        <button type="submit" className="primary" disabled={!name.trim()}>
          Liste anlegen
        </button>
        <button type="button" className="icon-button ghost" aria-label="Abbrechen" onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>
    </form>
  )
}

function BoardBackdrop({ board }: { board: Board }) {
  const style = useBoardStyle(board)
  return <div className="board-bg" style={style} aria-hidden="true" />
}

/** A board just made may not be in the snapshot yet; only a board that really is gone leads back. */
function MissingBoard({ id }: { id: string }) {
  const [gone, setGone] = useState(false)
  useEffect(() => {
    let alive = true
    void getRecord('boards', id).then((record) => alive && setGone(!record || !!record.deleted))
    return () => {
      alive = false
    }
  }, [id])
  return gone ? <Navigate to="/" replace /> : null
}
