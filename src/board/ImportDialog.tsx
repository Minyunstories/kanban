import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { applyImport, ImportError, parseImport, type ImportPlan, type ImportResult } from '../lib/importBoard'
import type { Board } from '../model/types'
import { readEverything } from '../storage/db'
import { Icon } from '../ui/Icon'
import './import-dialog.css'

interface Props {
  /** All boards that are not deleted, to find the one an earlier import made. */
  boards: Board[]
  /** Opened from a board: update this one. */
  target?: Board
  onDone: (result: ImportResult) => void
  onCancel: () => void
}

/** Brings in a project's state from a code session: pasted text or a .json file. */
export function ImportDialog({ boards, target, onDone, onCancel }: Props) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'update' | 'new'>('update')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    area.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  const parsed = useMemo((): { plan?: ImportPlan; error?: string } => {
    if (!text.trim()) return {}
    try {
      return { plan: parseImport(text) }
    } catch (error) {
      return { error: error instanceof ImportError ? error.message : 'Der Export konnte nicht gelesen werden.' }
    }
  }, [text])
  const plan = parsed.plan

  const earlier = plan?.key ? boards.find((b) => b.importKey === plan.key && !b.template) : undefined
  const updating = target ?? (mode === 'update' ? earlier : undefined)
  const otherProject = !!(target && plan?.key && target.importKey && target.importKey !== plan.key)
  const cardCount = plan?.lists.reduce((sum, list) => sum + list.cards.length, 0) ?? 0

  const readFile = async (file: File | undefined) => {
    if (!file) return
    try {
      setText(await file.text())
    } catch {
      setFailure('Die Datei konnte nicht gelesen werden.')
    }
  }

  const paste = async () => {
    try {
      setText(await navigator.clipboard.readText())
    } catch {
      setFailure('Kein Zugriff auf die Zwischenablage. Füge den Text mit lange drücken → Einfügen ein.')
    }
  }

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragOver(false)
    void readFile(event.dataTransfer.files[0])
  }

  const run = async () => {
    if (!plan) return
    setBusy(true)
    setFailure('')
    try {
      onDone(await applyImport(plan, await readEverything(), updating))
    } catch {
      setFailure('Der Import ist fehlgeschlagen. Es wurde nichts geändert.')
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="dialog import-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Projektstand importieren"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <h2>Projektstand importieren</h2>
        <p className="muted small">
          Sag in der Code-Session: <q>Exportiere mir den aktuellen Stand für mein Kanban Board</q>. Füge den JSON-Block hier ein oder wähle die Datei <code>kanban-export.json</code>.
        </p>
        <label className={`field import-drop${dragOver ? ' over' : ''}`} onDragOver={(e) => (e.preventDefault(), setDragOver(true))} onDragLeave={() => setDragOver(false)} onDrop={drop}>
          <span>Export</span>
          <textarea ref={area} rows={7} value={text} spellCheck={false} placeholder={'{ "kanban": 1, "project": { … }, "lists": [ … ] }'} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="button-row">
          <button type="button" className="small-button" onClick={() => void paste()}>
            <Icon name="paperclip" size={16} /> Aus Zwischenablage
          </button>
          <button type="button" className="small-button" onClick={() => fileInput.current?.click()}>
            <Icon name="folder" size={16} /> Datei wählen
          </button>
          {text && (
            <button type="button" className="small-button ghost" onClick={() => setText('')}>
              Leeren
            </button>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json,text/plain"
          hidden
          onChange={(e) => {
            void readFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        {parsed.error && <p className="status-error">{parsed.error}</p>}

        {plan && (
          <div className="import-preview">
            <div className="import-preview-head">
              <strong>{plan.name}</strong>
              <span className="muted small">
                {plan.lists.length} {plan.lists.length === 1 ? 'Liste' : 'Listen'} · {cardCount} {cardCount === 1 ? 'Karte' : 'Karten'}
                {plan.group && !updating ? ` · Gruppe „${plan.group}“` : ''}
              </span>
            </div>
            {plan.summary && <p className="small">{plan.summary}</p>}
            <ul className="import-lists">
              {plan.lists.map((list) => (
                <li key={list.name}>
                  <span>{list.name}</span>
                  <span className="count">{list.cards.length}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {plan && !target && earlier && (
          <fieldset className="import-mode">
            <legend className="visually-hidden">Wohin?</legend>
            <label className="check-field">
              <input type="radio" name="mode" checked={mode === 'update'} onChange={() => setMode('update')} />
              Board „{earlier.name}“ aktualisieren
            </label>
            <label className="check-field">
              <input type="radio" name="mode" checked={mode === 'new'} onChange={() => setMode('new')} />
              Neues Board anlegen
            </label>
          </fieldset>
        )}

        {plan && updating && (
          <p className="muted small">
            Karten aus früheren Importen werden aktualisiert und verschoben, entfernte kommen ins Archiv. Deine eigenen Karten, Bilder und der Hintergrund bleiben, wie sie sind.
          </p>
        )}
        {otherProject && <p className="status-error">Dieser Export gehört zu einem anderen Projekt ({plan!.key}) als dieses Board.</p>}
        {failure && <p className="status-error">{failure}</p>}

        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!plan || busy}>
            {busy ? 'Wird importiert …' : updating ? 'Aktualisieren' : 'Board anlegen'}
          </button>
        </div>
      </form>
    </div>
  )
}

/** „3 neu, 2 aktualisiert …“ for the toast after an import. */
export function importSummary(result: ImportResult): string {
  const isNew = !!result.before.boards?.[0]?.deleted
  const parts = [
    result.created && `${result.created} neu`,
    result.updated && `${result.updated} aktualisiert`,
    result.moved && `${result.moved} verschoben`,
    result.archived && `${result.archived} archiviert`,
  ].filter(Boolean)
  const head = isNew ? `Board „${result.board.name}“ importiert` : `„${result.board.name}“ aktualisiert`
  return parts.length ? `${head}: ${parts.join(', ')}` : `${head}: keine Änderungen`
}
