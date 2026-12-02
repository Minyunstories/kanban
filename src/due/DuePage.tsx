import { Link, useNavigate } from 'react-router-dom'
import type { KanbanSnapshot } from '../app/useKanban'
import { CardTile } from '../board/CardTile'
import { addDays, daysBetween, endOfWeek, today } from '../lib/dates'
import type { Card } from '../model/types'
import { boardStyle } from '../ui/background'
import { Icon } from '../ui/Icon'
import './due.css'

interface Bucket {
  id: string
  title: string
  cards: Card[]
}

/** Open cards with a deadline, from every board. */
export function dueCards(data: KanbanSnapshot): Card[] {
  const boards = new Set(data.boards.filter((b) => !b.template).map((b) => b.id))
  return data.cards
    .filter((c) => c.due && !c.done && !c.archived && boards.has(c.boardId))
    .sort((a, b) => a.due!.localeCompare(b.due!) || (a.time ?? '99').localeCompare(b.time ?? '99') || (a.priority ?? 9) - (b.priority ?? 9))
}

/** How many cards are late or due today (for the badge in the top bar). */
export function urgentCount(data: KanbanSnapshot): number {
  const now = today()
  return dueCards(data).filter((c) => c.due! <= now).length
}

export function DuePage({ data }: { data: KanbanSnapshot }) {
  const navigate = useNavigate()
  const now = today()
  const weekEnd = endOfWeek(now)
  const cards = dueCards(data)
  const buckets: Bucket[] = [
    { id: 'late', title: 'Überfällig', cards: cards.filter((c) => c.due! < now) },
    { id: 'today', title: 'Heute', cards: cards.filter((c) => c.due === now) },
    { id: 'tomorrow', title: 'Morgen', cards: cards.filter((c) => c.due === addDays(now, 1)) },
    { id: 'week', title: 'Diese Woche', cards: cards.filter((c) => c.due! > addDays(now, 1) && c.due! <= weekEnd) },
    { id: 'soon', title: 'Nächste 14 Tage', cards: cards.filter((c) => c.due! > weekEnd && daysBetween(now, c.due!) <= 14) },
    { id: 'later', title: 'Später', cards: cards.filter((c) => c.due! > weekEnd && daysBetween(now, c.due!) > 14) },
  ]
  const shown = buckets.filter((b) => b.cards.length > 0)

  return (
    <div className="page due-page">
      <header className="page-head">
        <h1>Fällig</h1>
      </header>
      {shown.length === 0 && (
        <p className="muted empty">Keine offenen Deadlines. Eine Deadline setzt du in der Karte, oder beim Anlegen mit „bis morgen“ oder „bis 24.12.“.</p>
      )}
      {shown.map((bucket) => (
        <section key={bucket.id} className={`due-bucket due-bucket-${bucket.id}`} aria-labelledby={`due-${bucket.id}`}>
          <h2 id={`due-${bucket.id}`}>
            {bucket.title} <span className="count">{bucket.cards.length}</span>
          </h2>
          <ul className="due-list">
            {bucket.cards.map((card) => {
              const board = data.boards.find((b) => b.id === card.boardId)
              const list = data.lists.find((l) => l.id === card.listId)
              return (
                <li key={card.id}>
                  {board && (
                    <Link to={`/board/${board.id}`} className="due-where">
                      <span className="due-swatch" style={boardStyle(board)} aria-hidden="true" />
                      <span>{board.name}</span>
                      {list && <span className="muted">› {list.name}</span>}
                    </Link>
                  )}
                  <CardTile card={card} board={board} onOpen={() => navigate(`/board/${card.boardId}?karte=${card.id}`)} />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {cards.length > 0 && (
        <p className="muted small">
          <Icon name="check" size={14} /> Erledigt-Haken oder archivierte Karten verschwinden von hier.
        </p>
      )}
    </div>
  )
}
