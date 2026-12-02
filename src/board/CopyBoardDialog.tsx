import { useEffect, useRef, useState } from 'react'
import type { Board } from '../model/types'

/** „Board kopieren“: name, with or without cards, as a template or as a normal board. */
export function CopyBoardDialog({ board, onCopy, onCancel }: { board: Board; onCopy: (options: { name: string; withCards: boolean; template: boolean }) => void; onCancel: () => void }) {
  const [name, setName] = useState(board.template ? board.name.replace(/^Vorlage:?\s*/i, '') : `${board.name} (Kopie)`)
  const [withCards, setWithCards] = useState(!!board.template)
  const [template, setTemplate] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.select()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={board.template ? 'Board aus Vorlage' : 'Board kopieren'}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onCopy({ name: name.trim(), withCards, template })
        }}
      >
        <h2>{board.template ? 'Neues Board aus dieser Vorlage' : 'Board kopieren'}</h2>
        <label className="field">
          <span>Name</span>
          <input ref={input} type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="check-field">
          <input type="checkbox" checked={withCards} onChange={(e) => setWithCards(e.target.checked)} />
          Karten mitnehmen (sonst nur Listen, Labels und Hintergrund)
        </label>
        {!board.template && (
          <label className="check-field">
            <input type="checkbox" checked={template} onChange={(e) => setTemplate(e.target.checked)} />
            Als Vorlage speichern
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!name.trim()}>
            {board.template ? 'Board anlegen' : 'Kopieren'}
          </button>
        </div>
      </form>
    </div>
  )
}
