import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { KanbanSnapshot } from '../app/useKanban'
import { CardSheet } from '../card/CardSheet'
import { rememberBoard } from '../lib/recent'
import type { Card, List } from '../model/types'
import { createList, deleteBoard, moveCard, moveList, updateBoard } from '../storage/records'
import { boardStyle } from '../ui/background'
import { ConfirmDialog } from '../ui/Dialogs'
import { Icon } from '../ui/Icon'
import { Menu } from '../ui/Menu'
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

function matches(card: Card, query: string): boolean {
  if (!query) return true
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const text = `${card.title} ${card.text ?? ''}`.toLowerCase()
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
  const [query, setQuery] = useState('')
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

  if (!board) return <Navigate to="/" replace />

  const visible = (list: List) => cardsOf(list.id).filter((c) => matches(c, query))
  const draggedCard = cardDrag.drag ? cards.find((c) => c.id === cardDrag.drag!.id) : undefined
  const draggedList = listDrag.drag ? lists.find((l) => l.id === listDrag.drag!.id) : undefined
  const shownCard = openCardId ? data.cards.find((c) => c.id === openCardId) : undefined

  return (
    <div className="board-page">
      <div className="board-bg" style={boardStyle(board)} aria-hidden="true" />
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
        <button type="button" className="icon-button board-bar-button" aria-label="Board-Menü" title="Board-Menü" onClick={(e) => setMenu(e.currentTarget)}>
          <Icon name="more" size={20} />
        </button>
      </div>

      <div className={`lists${cardDrag.drag || listDrag.drag ? ' is-dragging' : ''}`} ref={scroller}>
        {lists.map((list) => {
          const listTarget = listDrag.drag?.target
          const cardTarget = cardDrag.drag?.target?.listId === list.id ? cardDrag.drag.target : null
          return (
            <div key={list.id} className="list-slot">
              {listTarget && listTarget.beforeId === list.id && <div className="list-drop" aria-hidden="true" />}
              <ListColumn
                list={list}
                lists={lists}
                cards={visible(list)}
                allCards={cards}
                total={cardsOf(list.id).length}
                filtered={!!query}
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
          <CardTile card={draggedCard} />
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

      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { icon: 'palette', label: 'Name, Gruppe und Hintergrund', onSelect: () => setEditing(true) },
            { icon: 'plus', label: 'Liste hinzufügen', onSelect: () => setAddingList(true) },
            { icon: 'archive', label: archivedCount ? `Archiv (${archivedCount})` : 'Archiv', onSelect: () => setArchive(true) },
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
            void updateBoard(board, { name: values.name, groupId: values.groupId, color: values.color, pattern: values.pattern })
            setEditing(false)
          }}
        />
      )}
      {archive && <ArchiveDialog board={board} data={data} onOpen={(card) => openCard(card)} onClose={() => setArchive(false)} />}
      {deleting && (
        <ConfirmDialog
          message={`Board „${board.name}“ löschen?`}
          detail="Alle Listen, Karten und Bilder darauf werden gelöscht, auch auf deinen anderen Geräten. Das lässt sich nicht rückgängig machen."
          confirmLabel="Board löschen"
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            void deleteBoard(board, data).then(() => navigate('/', { replace: true }))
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
