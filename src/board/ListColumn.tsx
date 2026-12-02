import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import { parseQuick } from '../lib/quick'
import { today } from '../lib/dates'
import type { Card, List } from '../model/types'
import { createCard, deleteList, moveAllCards, renameList } from '../storage/records'
import { ConfirmDialog } from '../ui/Dialogs'
import { Icon } from '../ui/Icon'
import { Menu } from '../ui/Menu'
import { CardTile } from './CardTile'

interface Props {
  list: List
  lists: List[]
  /** The cards shown (filtered). */
  cards: Card[]
  /** Every open card of the board. */
  allCards: Card[]
  total: number
  filtered: boolean
  lifted: boolean
  draggedCardId: string | null
  cardTarget: { beforeId: string | null } | null
  onHeadPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onCardPointerDown: (card: Card) => (event: ReactPointerEvent<HTMLElement>) => void
  onOpenCard: (card: Card) => void
}

export function ListColumn({ list, lists, cards, allCards, total, filtered, lifted, draggedCardId, cardTarget, onHeadPointerDown, onCardPointerDown, onOpenCard }: Props) {
  const [composer, setComposer] = useState<'top' | 'bottom' | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(list.name)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [moveMenu, setMoveMenu] = useState<HTMLElement | null>(null)
  const [deleting, setDeleting] = useState(false)

  const saveName = () => {
    setRenaming(false)
    if (name.trim() && name.trim() !== list.name) void renameList(list, name)
    else setName(list.name)
  }

  const others = lists.filter((l) => l.id !== list.id)

  return (
    <section className={`list${lifted ? ' lifted-source' : ''}${cardTarget ? ' drop-here' : ''}`} data-list={list.id} aria-label={list.name}>
      <div className="list-head" onPointerDown={renaming ? undefined : onHeadPointerDown}>
        {renaming ? (
          <input
            type="text"
            className="list-name-input"
            autoFocus
            value={name}
            aria-label="Name der Liste"
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setName(list.name)
                setRenaming(false)
              }
            }}
          />
        ) : (
          <button type="button" className="list-name" onClick={() => setRenaming(true)} title="Umbenennen">
            {list.name}
          </button>
        )}
        <span className="list-count">{filtered ? `${cards.length}/${total}` : total}</span>
        <button type="button" className="icon-button ghost list-menu-button" aria-label={`Liste ${list.name}: Aktionen`} data-no-drag onClick={(e) => setMenu(e.currentTarget)}>
          <Icon name="more" size={18} />
        </button>
      </div>

      <div className="list-cards" data-scroll-y>
        {composer === 'top' && <Composer list={list} allCards={allCards} atTop onClose={() => setComposer(null)} />}
        <ul className="cards">
          {cards.map((card) => (
            <li key={card.id} data-card={card.id} className={draggedCardId === card.id ? 'lifted-source' : ''}>
              {cardTarget && cardTarget.beforeId === card.id && <div className="drop-line" aria-hidden="true" />}
              <CardTile card={card} onPointerDown={onCardPointerDown(card)} onOpen={() => onOpenCard(card)} />
            </li>
          ))}
          {cardTarget && cardTarget.beforeId === null && <li className="drop-line" aria-hidden="true" />}
        </ul>
        {composer === 'bottom' && <Composer list={list} allCards={allCards} onClose={() => setComposer(null)} />}
      </div>

      {composer !== 'bottom' && (
        <button type="button" className="add-card" onClick={() => setComposer('bottom')}>
          <Icon name="plus" size={17} />
          Karte hinzufügen
        </button>
      )}

      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { icon: 'plus', label: 'Karte oben hinzufügen', onSelect: () => setComposer('top') },
            { icon: 'edit', label: 'Umbenennen', onSelect: () => setRenaming(true) },
            ...(others.length && total ? [{ icon: 'move' as const, label: 'Alle Karten verschieben …', onSelect: () => setMoveMenu(menu) }] : []),
            'line',
            { icon: 'trash', label: 'Liste löschen', danger: true, onSelect: () => setDeleting(true) },
          ]}
        />
      )}
      {moveMenu && (
        <Menu
          anchor={moveMenu}
          onClose={() => setMoveMenu(null)}
          items={others.map((target) => ({ icon: 'arrowRight' as const, label: `nach „${target.name}“`, onSelect: () => void moveAllCards(list, target, allCards) }))}
        />
      )}
      {deleting && (
        <ConfirmDialog
          message={`Liste „${list.name}“ löschen?`}
          detail={total ? `Die ${total === 1 ? 'Karte' : `${total} Karten`} darin ${total === 1 ? 'wird' : 'werden'} mitgelöscht. Das lässt sich nicht rückgängig machen.` : undefined}
          confirmLabel="Liste löschen"
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            void deleteList(list, allCards)
          }}
        />
      )}
    </section>
  )
}

/** Writes cards one after another: Enter saves and stays open for the next. */
function Composer({ list, allCards, atTop, onClose }: { list: List; allCards: Card[]; atTop?: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const save = async () => {
    if (!title.trim()) return
    const quick = parseQuick(title, today())
    setTitle('')
    await createCard({ boardId: list.boardId, listId: list.id, ...quick }, allCards, { atTop })
  }
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <textarea
        autoFocus
        rows={2}
        value={title}
        placeholder="Titel der Karte, z. B. „Trailer schneiden !1 bis 24.12.“"
        aria-label="Titel der neuen Karte"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void save()
          }
          if (e.key === 'Escape') onClose()
        }}
        onBlur={() => !title.trim() && onClose()}
      />
      <div className="add-actions">
        <button type="submit" className="primary" disabled={!title.trim()} onMouseDown={(e) => e.preventDefault()}>
          Hinzufügen
        </button>
        <button type="button" className="icon-button ghost" aria-label="Schließen" onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>
    </form>
  )
}
