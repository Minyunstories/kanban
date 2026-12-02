import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { parseQuick } from '../lib/quick'
import { today } from '../lib/dates'
import { byOrder, createCard } from '../storage/records'
import type { KanbanSnapshot } from './useKanban'

const LAST_KEY = 'kb.share.list'

/** Text shared from another app (Android: Teilen → Kanban) becomes a card in a list of your choice. */
export function ShareDialog({ text, data, onDone }: { text: string; data: KanbanSnapshot; onDone: () => void }) {
  const navigate = useNavigate()
  const boards = data.boards.filter((b) => !b.template)
  const lists = data.lists
  const remembered = useMemo(() => {
    try {
      return localStorage.getItem(LAST_KEY) ?? ''
    } catch {
      return ''
    }
  }, [])
  const startList = lists.find((l) => l.id === remembered) ?? lists.find((l) => boards[0] && l.boardId === boards[0].id)
  const [boardId, setBoardId] = useState(startList?.boardId ?? boards[0]?.id ?? '')
  const boardLists = lists.filter((l) => l.boardId === boardId).sort(byOrder)
  const [listId, setListId] = useState(startList?.id ?? boardLists[0]?.id ?? '')
  const [firstLine, ...more] = text.split(/\r?\n/)
  const [title, setTitle] = useState(firstLine.length > 140 ? firstLine.slice(0, 140) : firstLine)
  const [notes, setNotes] = useState([firstLine.length > 140 ? firstLine : '', ...more].join('\n').trim())

  useEffect(() => {
    if (!boardLists.some((l) => l.id === listId)) setListId(boardLists[0]?.id ?? '')
  }, [boardId]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const list = lists.find((l) => l.id === listId)
    if (!list || !title.trim()) return
    const quick = parseQuick(title, today())
    const card = await createCard({ boardId: list.boardId, listId: list.id, ...quick, text: notes.trim() || undefined }, data.cards)
    try {
      localStorage.setItem(LAST_KEY, list.id)
    } catch {
      // Only a convenience.
    }
    onDone()
    navigate(`/board/${list.boardId}?karte=${card.id}`)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onDone()}>
      <form
        className="dialog share-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Als Karte speichern"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <h2>Als Karte speichern</h2>
        {boards.length === 0 ? (
          <p className="muted">Leg zuerst ein Board an, dann kannst du Geteiltes dort ablegen.</p>
        ) : (
          <>
            <label className="field">
              <span>Titel</span>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            {notes && (
              <label className="field">
                <span>Beschreibung</span>
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            )}
            <div className="field-row">
              <label className="field">
                <span>Board</span>
                <select value={boardId} onChange={(e) => setBoardId(e.target.value)}>
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Liste</span>
                <select value={listId} onChange={(e) => setListId(e.target.value)}>
                  {boardLists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onDone}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!listId || !title.trim()}>
            Karte anlegen
          </button>
        </div>
      </form>
    </div>
  )
}
