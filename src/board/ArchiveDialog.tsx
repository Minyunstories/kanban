import { useEffect } from 'react'
import type { KanbanSnapshot } from '../app/useKanban'
import type { Board, Card } from '../model/types'
import { deleteCard, restoreCard } from '../storage/records'
import { Icon } from '../ui/Icon'
import { undoable } from '../ui/undo'

/** Archived cards of one board: open, bring back or delete for good. */
export function ArchiveDialog({ board, data, onOpen, onClose }: { board: Board; data: KanbanSnapshot; onOpen: (card: Card) => void; onClose: () => void }) {
  const cards = data.cards.filter((c) => c.boardId === board.id && c.archived).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const live = data.cards.filter((c) => !c.archived)
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog archive-dialog" role="dialog" aria-modal="true" aria-label="Archiv">
        <div className="sheet-title-row">
          <h2>Archiv</h2>
          <button type="button" className="icon-button ghost" aria-label="Schließen" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        {cards.length === 0 ? (
          <p className="muted">Keine archivierten Karten. Archivieren nimmt eine Karte vom Board, ohne sie zu löschen.</p>
        ) : (
          <ul className="archive-list">
            {cards.map((card) => {
              const list = data.lists.find((l) => l.id === card.listId)
              return (
                <li key={card.id}>
                  <button
                    type="button"
                    className="ghost archive-title"
                    onClick={() => {
                      onClose()
                      onOpen(card)
                    }}
                  >
                    <span>{card.title}</span>
                    <span className="muted small">{list ? `aus „${list.name}“` : 'Liste gelöscht'}</span>
                  </button>
                  <button type="button" className="icon-button ghost" aria-label="Zurück aufs Board" title="Zurück aufs Board" onClick={() => void restoreCard(card, data.lists, live)}>
                    <Icon name="restore" size={18} />
                  </button>
                  <button type="button" className="icon-button ghost danger" aria-label="Endgültig löschen" title="Endgültig löschen" onClick={() => void undoable(`„${card.title}“ gelöscht`, { cards: [card] }, () => deleteCard(card))}>
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
