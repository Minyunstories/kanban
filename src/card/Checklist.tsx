import { useState } from 'react'
import type { Card, CheckItem } from '../model/types'
import { newId, updateCard } from '../storage/records'
import { Icon } from '../ui/Icon'

/** Steps to tick off inside a card, with progress. Enter adds the next one right away. */
export function Checklist({ card }: { card: Card }) {
  const items = card.checklist ?? []
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const done = items.filter((i) => i.done).length
  const save = (next: CheckItem[]) => updateCard(card, { checklist: next.length ? next : undefined })

  const add = () => {
    const value = text.trim()
    if (!value) return
    // Several lines pasted at once become several steps.
    const added = value.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\[[ x]\])\s*/i, '').trim()).filter(Boolean)
    void save([...items, ...added.map((t) => ({ id: newId(), text: t }))])
    setText('')
  }

  const shown = hideDone ? items.filter((i) => !i.done) : items
  const percent = items.length ? Math.round((done / items.length) * 100) : 0

  return (
    <section className="card-section">
      <div className="section-head">
        <h3>
          <Icon name="check" size={18} /> Checkliste
          {items.length > 0 && <span className="muted small">{done}/{items.length}</span>}
        </h3>
        {done > 0 && (
          <button type="button" className="ghost small-button" onClick={() => setHideDone(!hideDone)}>
            {hideDone ? 'Erledigte zeigen' : 'Erledigte ausblenden'}
          </button>
        )}
        {!adding && (
          <button type="button" className="small-button" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Punkt
          </button>
        )}
      </div>
      {items.length > 0 && (
        <div className={`progress${percent === 100 ? ' full' : ''}`} aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </div>
      )}
      {shown.length > 0 && (
        <ul className="checklist">
          {shown.map((item) => (
            <li key={item.id} className={item.done ? 'done' : ''}>
              <input
                type="checkbox"
                checked={!!item.done}
                aria-label={item.text}
                onChange={(e) => void save(items.map((i) => (i.id === item.id ? { ...i, done: e.target.checked ? (true as const) : undefined } : i)))}
              />
              {editing === item.id ? (
                <input
                  type="text"
                  autoFocus
                  defaultValue={item.text}
                  aria-label="Punkt bearbeiten"
                  onBlur={(e) => {
                    setEditing(null)
                    const value = e.target.value.trim()
                    if (value && value !== item.text) void save(items.map((i) => (i.id === item.id ? { ...i, text: value } : i)))
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      setEditing(null)
                    }
                  }}
                />
              ) : (
                <button type="button" className="check-text" onClick={() => setEditing(item.id)}>
                  {item.text}
                </button>
              )}
              <button type="button" className="icon-button ghost check-remove" aria-label={`„${item.text}“ entfernen`} onClick={() => void save(items.filter((i) => i.id !== item.id))}>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <form
          className="check-add"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <input
            type="text"
            autoFocus
            value={text}
            placeholder="Nächster Schritt …"
            aria-label="Neuer Punkt"
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text')
              if (!pasted.includes('\n')) return
              e.preventDefault()
              setText(pasted)
              requestAnimationFrame(() => (e.target as HTMLInputElement).form?.requestSubmit())
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setAdding(false)
              }
            }}
            onBlur={() => !text.trim() && setAdding(false)}
          />
          <button type="submit" className="primary" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()}>
            Hinzufügen
          </button>
        </form>
      )}
    </section>
  )
}
