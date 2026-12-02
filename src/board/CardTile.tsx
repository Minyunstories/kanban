import type { PointerEvent as ReactPointerEvent } from 'react'
import { dueState, formatDay, today } from '../lib/dates'
import { useImageUrl } from '../lib/images'
import { PRIORITY_LABEL, type Board, type Card } from '../model/types'
import { labelsOf } from './LabelsDialog'
import { coverOf } from '../storage/records'
import { Icon } from '../ui/Icon'

/** The card front: cover picture, priority, title, deadline and small hints. */
export function CardTile({ card, board, onPointerDown, onOpen }: { card: Card; board?: Board; onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void; onOpen?: () => void }) {
  const labels = labelsOf(card.labels, board)
  const steps = card.checklist?.length ?? 0
  const stepsDone = card.checklist?.filter((i) => i.done).length ?? 0
  const cover = coverOf(card)
  const url = useImageUrl(cover?.id)
  const now = today()
  const state = card.due ? dueState(card.due, card.done, now) : null
  const images = card.images?.length ?? 0
  const hasMeta = card.due || card.text || images > (cover ? 1 : 0) || steps > 0
  return (
    <button type="button" className={`card${card.priority ? ` prio-${card.priority}` : ''}`} onPointerDown={onPointerDown} onClick={onOpen} onContextMenu={(e) => onPointerDown && e.preventDefault()}>
      {cover && (
        <span className="card-cover" style={{ aspectRatio: `${cover.width} / ${Math.min(cover.height, cover.width * 0.75)}` }}>
          {url ? <img src={url} alt="" draggable={false} /> : <span className="card-cover-wait"><Icon name="image" size={22} /></span>}
        </span>
      )}
      <span className="card-inner">
        {(card.priority || labels.length > 0) && (
          <span className="chips">
            {card.priority && <span className={`prio-chip prio-chip-${card.priority}`}>{PRIORITY_LABEL[card.priority]}</span>}
            {labels.map((l) => (
              <span key={l.id} className={`label-chip${l.name ? '' : ' plain'}`} style={{ background: l.color }} title={l.name || undefined}>
                {l.name}
              </span>
            ))}
          </span>
        )}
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
            {steps > 0 && (
              <span className={`meta-icon${stepsDone === steps ? ' steps-done' : ''}`} title="Checkliste">
                <Icon name="check" size={14} />
                {stepsDone}/{steps}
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
