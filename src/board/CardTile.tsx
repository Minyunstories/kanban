import type { PointerEvent as ReactPointerEvent } from 'react'
import { dueState, formatDay, today } from '../lib/dates'
import { useImageUrl } from '../lib/images'
import { PRIORITY_LABEL, type Card } from '../model/types'
import { coverOf } from '../storage/records'
import { Icon } from '../ui/Icon'

/** The card front: cover picture, priority, title, deadline and small hints. */
export function CardTile({ card, onPointerDown, onOpen }: { card: Card; onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void; onOpen?: () => void }) {
  const cover = coverOf(card)
  const url = useImageUrl(cover?.id)
  const now = today()
  const state = card.due ? dueState(card.due, card.done, now) : null
  const images = card.images?.length ?? 0
  const hasMeta = card.due || card.text || images > (cover ? 1 : 0)
  return (
    <button type="button" className={`card${card.priority ? ` prio-${card.priority}` : ''}`} onPointerDown={onPointerDown} onClick={onOpen} onContextMenu={(e) => onPointerDown && e.preventDefault()}>
      {cover && (
        <span className="card-cover" style={{ aspectRatio: `${cover.width} / ${Math.min(cover.height, cover.width * 0.75)}` }}>
          {url ? <img src={url} alt="" draggable={false} /> : <span className="card-cover-wait"><Icon name="image" size={22} /></span>}
        </span>
      )}
      <span className="card-inner">
        {card.priority && <span className={`prio-chip prio-chip-${card.priority}`}>{PRIORITY_LABEL[card.priority]}</span>}
        <span className="card-title">{card.title}</span>
        {hasMeta && (
          <span className="card-meta">
            {card.due && state && (
              <span className={`due-chip due-${state}`} title={state === 'late' ? 'Überfällig' : state === 'done' ? 'Erledigt' : 'Deadline'}>
                <Icon name={state === 'done' ? 'check' : 'clock'} size={13} />
                {formatDay(card.due, now)}
                {card.time && ` ${card.time}`}
              </span>
            )}
            {card.text && (
              <span className="meta-icon" title="Hat eine Beschreibung">
                <Icon name="text" size={14} />
              </span>
            )}
            {images > 0 && (
              <span className="meta-icon" title={`${images} ${images === 1 ? 'Bild' : 'Bilder'}`}>
                <Icon name="paperclip" size={14} />
                {images}
              </span>
            )}
          </span>
        )}
      </span>
    </button>
  )
}
