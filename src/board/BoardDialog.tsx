import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BOARD_COLORS, PATTERNS, type Board, type Group, type PatternId } from '../model/types'
import { backgroundStyle } from '../ui/background'
import { Icon } from '../ui/Icon'
import './board-dialog.css'

export interface BoardValues {
  name: string
  groupId?: string
  color: string
  pattern: PatternId
}

interface Props {
  board?: Board
  groups: Group[]
  defaultGroupId?: string
  /** For a new board: which colour comes first. */
  suggestedColor?: string
  onSave: (values: BoardValues) => void
  onCancel: () => void
}

/** Name, group, colour and pattern of a board; for a new board and to change an existing one. */
export function BoardDialog({ board, groups, defaultGroupId, suggestedColor, onSave, onCancel }: Props) {
  const [name, setName] = useState(board?.name ?? '')
  const [groupId, setGroupId] = useState(board ? board.groupId ?? '' : defaultGroupId ?? '')
  const [color, setColor] = useState(board?.color ?? suggestedColor ?? BOARD_COLORS[0])
  const [pattern, setPattern] = useState<PatternId>(board?.pattern ?? 'none')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    onSave({ name: name.trim(), groupId: groupId || undefined, color, pattern })
  }

  const custom = !(BOARD_COLORS as readonly string[]).includes(color)

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <form className="dialog board-dialog" role="dialog" aria-modal="true" aria-label={board ? 'Board bearbeiten' : 'Neues Board'} onSubmit={submit}>
        <div className="board-preview" style={backgroundStyle(color, pattern)} aria-hidden="true">
          <span className="board-preview-name">{name.trim() || 'Neues Board'}</span>
          <span className="board-preview-lists">
            <i />
            <i />
            <i />
          </span>
        </div>
        <h2>{board ? 'Board bearbeiten' : 'Neues Board'}</h2>
        <label className="field">
          <span>Name</span>
          <input ref={input} type="text" value={name} placeholder="z. B. Spiel-Release" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Gruppe</span>
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">Ohne Gruppe</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="swatch-field">
          <legend>Hintergrund</legend>
          <div className="swatches">
            {BOARD_COLORS.map((c) => (
              <button key={c} type="button" className={`swatch${c === color ? ' chosen' : ''}`} style={{ background: c }} aria-label={`Farbe ${c}`} aria-pressed={c === color} onClick={() => setColor(c)}>
                {c === color && <Icon name="check" size={16} />}
              </button>
            ))}
            <label className={`swatch swatch-custom${custom ? ' chosen' : ''}`} style={custom ? { background: color } : undefined} title="Eigene Farbe">
              <input type="color" value={color} aria-label="Eigene Farbe" onChange={(e) => setColor(e.target.value)} />
              {custom ? <Icon name="check" size={16} /> : <Icon name="palette" size={16} />}
            </label>
          </div>
        </fieldset>
        <fieldset className="swatch-field">
          <legend>Muster</legend>
          <div className="patterns">
            {PATTERNS.map((p) => (
              <button key={p.id} type="button" className={`pattern-choice${p.id === pattern ? ' chosen' : ''}`} aria-pressed={p.id === pattern} onClick={() => setPattern(p.id)}>
                <span className="pattern-sample" style={backgroundStyle(color, p.id)} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!name.trim()}>
            {board ? 'Speichern' : 'Board anlegen'}
          </button>
        </div>
      </form>
    </div>
  )
}
