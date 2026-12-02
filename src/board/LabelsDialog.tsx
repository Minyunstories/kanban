import { useEffect, useState } from 'react'
import { LABEL_COLORS, type Board, type Label } from '../model/types'
import { newId, updateBoard } from '../storage/records'
import { Icon } from '../ui/Icon'

/** The labels of one board: name and colour. A label without name is a plain colour. */
export function LabelsDialog({ board, onClose }: { board: Board; onClose: () => void }) {
  const [labels, setLabels] = useState<Label[]>(board.labels ?? [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const change = (id: string, patch: Partial<Label>) => setLabels(labels.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const save = () => {
    void updateBoard(board, { labels: labels.length ? labels.map((l) => ({ ...l, name: l.name.trim() })) : undefined })
    onClose()
  }
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog labels-dialog" role="dialog" aria-modal="true" aria-label="Labels">
        <h2>Labels für „{board.name}“</h2>
        {labels.length === 0 && <p className="muted small">Noch keine Labels. Labels markieren Karten farbig, z. B. „Bug“, „Grafik“ oder „Musik“, und lassen sich filtern.</p>}
        <ul className="label-edit-list">
          {labels.map((label) => (
            <li key={label.id}>
              <span className="label-color-row">
                {LABEL_COLORS.map((c) => (
                  <button key={c} type="button" className={`label-dot${c === label.color ? ' chosen' : ''}`} style={{ background: c }} aria-label={`Farbe ${c}`} aria-pressed={c === label.color} onClick={() => change(label.id, { color: c })} />
                ))}
              </span>
              <span className="label-name-row">
                <input type="text" value={label.name} placeholder="Name (optional)" aria-label="Name des Labels" onChange={(e) => change(label.id, { name: e.target.value })} style={{ borderColor: label.color }} />
                <button type="button" className="icon-button ghost danger" aria-label="Label löschen" onClick={() => setLabels(labels.filter((l) => l.id !== label.id))}>
                  <Icon name="trash" size={18} />
                </button>
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="small-button add-label" onClick={() => setLabels([...labels, { id: newId(), name: '', color: LABEL_COLORS[labels.length % LABEL_COLORS.length] }])}>
          <Icon name="plus" size={16} /> Label
        </button>
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="primary" onClick={save}>
            Speichern
          </button>
        </div>
      </div>
    </div>
  )
}

/** The board's labels on a card, in the board's order (labels removed from the board are left out). */
export function labelsOf(labelIds: string[] | undefined, board: Board | undefined): Label[] {
  if (!labelIds?.length || !board?.labels) return []
  return board.labels.filter((l) => labelIds.includes(l.id))
}
