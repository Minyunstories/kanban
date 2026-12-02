import { useCallback, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { KanbanSnapshot } from '../app/useKanban'
import { BoardDialog, type BoardValues } from '../board/BoardDialog'
import { ImportDialog, importSummary } from '../board/ImportDialog'
import { dueState } from '../lib/dates'
import { recentBoards } from '../lib/recent'
import { BOARD_COLORS, type Board, type Group } from '../model/types'
import { copyBoard, createBoard, createGroup, deleteGroup, moveBoard, moveGroup, renameGroup, updateBoard } from '../storage/records'
import { boardStyle, useBoardStyle } from '../ui/background'
import { ConfirmDialog, PromptDialog } from '../ui/Dialogs'
import { Icon } from '../ui/Icon'
import { Menu } from '../ui/Menu'
import { offerUndo, undoable } from '../ui/undo'
import { useDrag } from '../ui/useDrag'
import { useKeys } from '../ui/useKeys'
import './dashboard.css'

interface Target {
  groupId: string
  beforeId: string | null
}

const COLLAPSED_KEY = 'kb.collapsed'

function loadCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function DashboardPage({ data }: { data: KanbanSnapshot }) {
  const navigate = useNavigate()
  const [newBoard, setNewBoard] = useState<{ groupId?: string } | null>(null)
  const [newGroup, setNewGroup] = useState(false)
  const [importing, setImporting] = useState(false)
  const [renaming, setRenaming] = useState<Group | null>(null)
  const [deleting, setDeleting] = useState<Group | null>(null)
  const [menu, setMenu] = useState<{ group: Group; anchor: HTMLElement } | null>(null)
  const [collapsed, setCollapsed] = useState(loadCollapsed)

  const stats = useMemo(() => {
    const result = new Map<string, { open: number; late: number }>()
    for (const card of data.cards) {
      if (card.archived) continue
      const entry = result.get(card.boardId) ?? { open: 0, late: 0 }
      entry.open++
      if (card.due && dueState(card.due, card.done) === 'late') entry.late++
      result.set(card.boardId, entry)
    }
    return result
  }, [data.cards])

  const groupIds = new Set(data.groups.map((g) => g.id))
  const boards = data.boards.filter((b) => !b.template)
  const templates = data.boards.filter((b) => b.template)
  const ungrouped = boards.filter((b) => !b.groupId || !groupIds.has(b.groupId))
  const starred = boards.filter((b) => b.starred)
  const recent = recentBoards()
    .map((id) => boards.find((b) => b.id === id))
    .filter((b): b is Board => !!b)
    .slice(0, 4)

  const findTarget = useCallback((x: number, y: number, id: string): Target | null => {
    const sections = [...document.querySelectorAll<HTMLElement>('[data-group]')]
    const section = sections.find((el) => {
      const rect = el.getBoundingClientRect()
      return y >= rect.top && y <= rect.bottom && x >= rect.left && x <= rect.right
    })
    if (!section) return null
    const tiles = [...section.querySelectorAll<HTMLElement>('[data-tile]')].filter((el) => el.dataset.tile !== id)
    // Tiles flow in rows: the first tile whose row is below, or whose middle is right of the pointer.
    const before = tiles.find((el) => {
      const rect = el.getBoundingClientRect()
      return rect.top > y || (y >= rect.top && y <= rect.bottom && x < rect.left + rect.width / 2)
    })
    return { groupId: section.dataset.group!, beforeId: before?.dataset.tile ?? null }
  }, [])

  const { drag, start, justDragged } = useDrag<Target>({
    findTarget,
    onDrop: (id, target) => {
      const board = data.boards.find((b) => b.id === id)
      if (board) void moveBoard(board, target.groupId || undefined, target.beforeId, data.boards)
    },
  })

  useKeys({ n: () => setNewBoard({}), g: () => setNewGroup(true) })

  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
    } catch {
      // Remembering is a convenience only.
    }
  }

  const open = (board: Board) => {
    if (!justDragged.current) navigate(`/board/${board.id}`)
  }

  const save = async (values: BoardValues) => {
    const template = values.templateId ? data.boards.find((b) => b.id === values.templateId) : undefined
    const board = template
      ? await copyBoard({ ...template, color: values.color, pattern: values.pattern, image: values.image ?? template.image }, data, { name: values.name, withCards: true, groupId: values.groupId ?? '' })
      : await createBoard(values, data.boards)
    setNewBoard(null)
    navigate(`/board/${board.id}`)
  }

  const tiles = (boards: Board[], groupId: string, draggable: boolean) => (
    <ul className="tiles">
      {boards.map((board) => (
        <li key={board.id} data-tile={draggable ? board.id : undefined} className={drag?.id === board.id && draggable ? 'lifted-source' : ''}>
          {draggable && drag?.target?.groupId === groupId && drag.target.beforeId === board.id && <span className="tile-drop" aria-hidden="true" />}
          <BoardTile board={board} stats={stats.get(board.id)} onOpen={() => open(board)} onPointerDown={draggable ? start(board.id) : undefined} />
        </li>
      ))}
      {draggable && drag?.target?.groupId === groupId && drag.target.beforeId === null && (
        <li>
          <span className="tile-drop" aria-hidden="true" />
        </li>
      )}
      {draggable && (
        <li>
          <button type="button" className="tile tile-new" onClick={() => setNewBoard({ groupId: groupId || undefined })}>
            <Icon name="plus" size={20} />
            Neues Board
          </button>
        </li>
      )}
    </ul>
  )

  const dragged = drag ? data.boards.find((b) => b.id === drag.id) : undefined
  const empty = data.boards.length === 0

  return (
    <div className="page dashboard">
      <header className="page-head dashboard-head">
        <h1>Deine Boards</h1>
        <div className="dashboard-actions">
          <button type="button" className="import-button" aria-label="Importieren" onClick={() => setImporting(true)} title="Projektstand aus einer Code-Session importieren">
            <Icon name="download" size={18} />
            <span>Importieren</span>
          </button>
          <button type="button" onClick={() => setNewGroup(true)}>
            <Icon name="folder" size={18} />
            <span>Neue Gruppe</span>
          </button>
          <button type="button" className="primary" onClick={() => setNewBoard({})}>
            <Icon name="plus" size={18} />
            <span>Neues Board</span>
          </button>
        </div>
      </header>

      {empty && (
        <div className="welcome">
          <h2>Willkommen!</h2>
          <p className="muted">Leg dein erstes Board an. Es bekommt die Listen „Zu erledigen“, „In Arbeit“ und „Erledigt“, die du beliebig umbenennen, verschieben und ergänzen kannst.</p>
          <button type="button" className="primary" onClick={() => setNewBoard({})}>
            Erstes Board anlegen
          </button>
        </div>
      )}

      {starred.length > 0 && (
        <section className="group-section" aria-labelledby="starred-heading">
          <div className="group-head">
            <h2 id="starred-heading">
              <Icon name="star" size={18} /> Favoriten
            </h2>
          </div>
          {tiles(starred, '★', false)}
        </section>
      )}

      {recent.length > 0 && boards.length > 4 && (
        <section className="group-section" aria-labelledby="recent-heading">
          <div className="group-head">
            <h2 id="recent-heading">
              <Icon name="clock" size={18} /> Zuletzt geöffnet
            </h2>
          </div>
          {tiles(recent, '⏱', false)}
        </section>
      )}

      {data.groups.map((group, index) => {
        const inGroup = boards.filter((b) => b.groupId === group.id)
        const isCollapsed = collapsed.has(group.id) && !drag
        return (
          <section key={group.id} className="group-section" data-group={group.id} aria-labelledby={`g-${group.id}`}>
            <div className="group-head">
              <button type="button" className="ghost group-toggle" aria-expanded={!isCollapsed} onClick={() => toggle(group.id)}>
                <Icon name={isCollapsed ? 'next' : 'down'} size={18} />
                <h2 id={`g-${group.id}`}>{group.name}</h2>
                <span className="count">{inGroup.length}</span>
              </button>
              <button
                type="button"
                className="icon-button ghost"
                aria-label={`Gruppe ${group.name}: Aktionen`}
                onClick={(event) => setMenu({ group, anchor: event.currentTarget })}
                data-index={index}
              >
                <Icon name="more" size={20} />
              </button>
            </div>
            {!isCollapsed && tiles(inGroup, group.id, true)}
          </section>
        )
      })}

      {!empty && (ungrouped.length > 0 || data.groups.length === 0 || drag) && (
        <section className="group-section" data-group="" aria-labelledby="ungrouped-heading">
          <div className="group-head">
            <h2 id="ungrouped-heading">{data.groups.length > 0 ? 'Ohne Gruppe' : 'Alle Boards'}</h2>
            <span className="count">{ungrouped.length}</span>
          </div>
          {tiles(ungrouped, '', true)}
        </section>
      )}

      {templates.length > 0 && (
        <section className="group-section" aria-labelledby="templates-heading">
          <div className="group-head">
            <h2 id="templates-heading">
              <Icon name="copy" size={18} /> Vorlagen
            </h2>
            <span className="count">{templates.length}</span>
          </div>
          {tiles(templates, '◇', false)}
        </section>
      )}

      {!empty && <p className="muted small dashboard-hint">Boards lassen sich zwischen Gruppen ziehen. Auf dem Handy erst kurz gedrückt halten.</p>}

      {drag && dragged && (
        <div className="tile tile-ghost" style={{ ...boardStyle(dragged), width: drag.width, height: drag.height, transform: `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(2deg)` }} aria-hidden="true">
          <span className="tile-name">{dragged.name}</span>
        </div>
      )}

      {menu && (
        <Menu
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          items={[
            { icon: 'plus', label: 'Neues Board hier', onSelect: () => setNewBoard({ groupId: menu.group.id }) },
            { icon: 'edit', label: 'Umbenennen', onSelect: () => setRenaming(menu.group) },
            'line',
            ...(data.groups[0]?.id !== menu.group.id
              ? [{ icon: 'up' as const, label: 'Nach oben', onSelect: () => void moveGroup(menu.group, data.groups[data.groups.indexOf(menu.group) - 1].id, data.groups) }]
              : []),
            ...(data.groups.at(-1)?.id !== menu.group.id
              ? [{ icon: 'down' as const, label: 'Nach unten', onSelect: () => void moveGroup(menu.group, data.groups[data.groups.indexOf(menu.group) + 2]?.id ?? null, data.groups) }]
              : []),
            'line',
            { icon: 'trash', label: 'Gruppe auflösen', danger: true, onSelect: () => setDeleting(menu.group) },
          ]}
        />
      )}

      {newBoard && (
        <BoardDialog
          groups={data.groups}
          templates={templates}
          defaultGroupId={newBoard.groupId}
          suggestedColor={BOARD_COLORS[data.boards.length % BOARD_COLORS.length]}
          onSave={(values) => void save(values)}
          onCancel={() => setNewBoard(null)}
        />
      )}
      {importing && (
        <ImportDialog
          boards={data.boards}
          onCancel={() => setImporting(false)}
          onDone={(result) => {
            setImporting(false)
            offerUndo(importSummary(result), result.before)
            navigate(`/board/${result.board.id}`)
          }}
        />
      )}
      {newGroup && (
        <PromptDialog
          heading="Neue Gruppe"
          label="Name der Gruppe"
          confirmLabel="Anlegen"
          onCancel={() => setNewGroup(false)}
          onConfirm={(name) => {
            if (name.trim()) void createGroup(name, data.groups)
            setNewGroup(false)
          }}
        />
      )}
      {renaming && (
        <PromptDialog
          heading="Gruppe umbenennen"
          initialValue={renaming.name}
          confirmLabel="Speichern"
          onCancel={() => setRenaming(null)}
          onConfirm={(name) => {
            if (name.trim()) void renameGroup(renaming, name)
            setRenaming(null)
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          message={`Gruppe „${deleting.name}“ auflösen?`}
          detail="Die Boards darin bleiben erhalten und stehen danach unter „Ohne Gruppe“."
          confirmLabel="Auflösen"
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            void undoable(`Gruppe „${deleting.name}“ aufgelöst`, { groups: [deleting], boards: data.boards.filter((b) => b.groupId === deleting.id) }, () => deleteGroup(deleting, data.boards))
            setDeleting(null)
          }}
        />
      )}
    </div>
  )
}

function BoardTile({ board, stats, onOpen, onPointerDown }: { board: Board; stats?: { open: number; late: number }; onOpen: () => void; onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void }) {
  const style = useBoardStyle(board)
  return (
    <div className="tile" style={style} onPointerDown={onPointerDown}>
      <button type="button" className="tile-open" onClick={onOpen} onContextMenu={(e) => onPointerDown && e.preventDefault()}>
        <span className="tile-name">{board.name}</span>
        <span className="tile-meta">
          {board.template && <span className="tile-template">Vorlage</span>}
          {stats?.open ? `${stats.open} ${stats.open === 1 ? 'Karte' : 'Karten'}` : 'Leer'}
          {stats?.late ? <span className="tile-late">{stats.late} überfällig</span> : null}
        </span>
      </button>
      <button
        type="button"
        className={`tile-star${board.starred ? ' on' : ''}`}
        aria-label={board.starred ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten'}
        aria-pressed={!!board.starred}
        title={board.starred ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten'}
        data-no-drag
        onClick={() => void updateBoard(board, { starred: board.starred ? undefined : true })}
      >
        <Icon name="star" size={18} />
      </button>
    </div>
  )
}
