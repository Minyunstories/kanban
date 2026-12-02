import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import { LabelsDialog } from '../board/LabelsDialog'
import { Checklist } from './Checklist'
import type { KanbanSnapshot } from '../app/useKanban'
import { dueState, formatDayLong } from '../lib/dates'
import { imageFiles, prepareImage, useImageUrl } from '../lib/images'
import { PRIORITY_LABEL, type Attachment, type Card, type Priority } from '../model/types'
import { archiveCard, attachImages, copyCard, byOrder, coverOf, deleteCard, moveCard, removeImage, restoreCard, updateCard } from '../storage/records'
import { Icon } from '../ui/Icon'
import { useRestoreFocus } from '../ui/useRestoreFocus'
import { offerUndo, undoable } from '../ui/undo'
import { renderMarkdown } from './markdown'
import { downloadIcs, googleCalendarUrl, tasksAppUrl } from './links'
import { Menu } from '../ui/Menu'
import './card.css'

interface Props {
  card: Card
  data: KanbanSnapshot
  onClose: () => void
}

/** Everything about one card: a window on a large screen, the whole screen on the phone. */
export function CardSheet({ card, data, onClose }: Props) {
  const sheet = useRef<HTMLDivElement>(null)
  useRestoreFocus(sheet)
  const [title, setTitle] = useState(card.title)
  const [text, setText] = useState(card.text ?? '')
  const [editingText, setEditingText] = useState(!card.text)
  const [busy, setBusy] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [viewing, setViewing] = useState<Attachment | null>(null)
  const [dropping, setDropping] = useState(false)
  const [editLabels, setEditLabels] = useState(false)
  const [sendMenu, setSendMenu] = useState<HTMLElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const latest = useRef(card)
  latest.current = card

  // Another device changed the card: take over what is not being typed right now.
  useEffect(() => {
    if (document.activeElement?.getAttribute('data-field') !== 'title') setTitle(card.title)
    if (document.activeElement?.getAttribute('data-field') !== 'text') setText(card.text ?? '')
  }, [card.title, card.text])

  const saveTitle = () => {
    const value = title.trim()
    if (!value) return setTitle(latest.current.title)
    if (value !== latest.current.title) void updateCard(latest.current, { title: value })
  }
  const saveText = () => {
    if (text !== (latest.current.text ?? '')) void updateCard(latest.current, { text: text.trim() ? text : undefined })
  }

  const close = () => {
    saveTitle()
    saveText()
    onClose()
  }
  const closeRef = useRef(close)
  closeRef.current = close

  const addFiles = async (files: Blob[]) => {
    if (files.length === 0) return
    setProblem(null)
    setBusy((n) => n + files.length)
    try {
      const prepared = []
      for (const file of files) prepared.push(await prepareImage(file, file instanceof File && file.name ? file.name : `Screenshot ${new Date().toLocaleString('de-DE')}`))
      await attachImages(latest.current, prepared)
    } catch {
      setProblem('Das Bild konnte nicht gelesen werden. Versuch es mit PNG, JPEG oder WebP.')
    } finally {
      setBusy((n) => n - files.length)
    }
  }
  const addRef = useRef(addFiles)
  addRef.current = addFiles

  // Esc closes; a pasted picture (e.g. a screenshot) is attached.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      closeRef.current()
    }
    const onPaste = (event: ClipboardEvent) => {
      const files = imageFiles(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      void addRef.current(files)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

  const board = data.boards.find((b) => b.id === card.boardId)
  const boardLists = data.lists.filter((l) => l.boardId === card.boardId).sort(byOrder)
  const live = data.cards.filter((c) => !c.archived)
  const state = card.due ? dueState(card.due, card.done) : null
  const cover = coverOf(card)

  const moveTo = (listId: string) => {
    const list = data.lists.find((l) => l.id === listId)
    if (list && list.id !== card.listId) void moveCard(card, list, null, live)
  }

  const moveToBoard = (boardId: string) => {
    const first = data.lists.filter((l) => l.boardId === boardId).sort(byOrder)[0]
    const target = data.boards.find((b) => b.id === boardId)
    if (first && target) void undoable(`Karte nach „${target.name}“ verschoben`, { cards: [card] }, () => moveCard(card, first, null, live))
  }

  return (
    <div className="dialog-backdrop card-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div
        ref={sheet}
        className={`card-sheet${dropping ? ' dropping' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={card.title}
        onDragOver={(event) => {
          if (![...event.dataTransfer.items].some((i) => i.kind === 'file')) return
          event.preventDefault()
          setDropping(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropping(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDropping(false)
          void addFiles(imageFiles(event.dataTransfer))
        }}
      >
        <div className="card-sheet-top">
          <span className="card-sheet-where">
            <Icon name="board" size={16} />
            <span className="muted">{board?.name}</span>
            <span className="muted">›</span>
            <select value={card.listId} aria-label="Liste" onChange={(e) => moveTo(e.target.value)} disabled={!!card.archived}>
              {boardLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </span>
          <button type="button" className="icon-button ghost" aria-label="Schließen" onClick={close}>
            <Icon name="close" size={22} />
          </button>
        </div>

        {card.archived && (
          <div className="archived-note">
            <Icon name="archive" size={18} />
            <span>Diese Karte ist archiviert.</span>
            <button type="button" onClick={() => void restoreCard(card, data.lists, live)}>
              Zurück aufs Board
            </button>
          </div>
        )}

        <textarea
          className="card-sheet-title"
          data-field="title"
          rows={1}
          value={title}
          aria-label="Titel"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          ref={(el) => autosize(el)}
          onInput={(e) => autosize(e.currentTarget)}
        />

        <div className="card-props">
          <div className="prop">
            <span className="prop-label">Priorität</span>
            <div className="segmented" role="group" aria-label="Priorität">
              <button type="button" aria-pressed={!card.priority} className={!card.priority ? 'on' : ''} onClick={() => void updateCard(card, { priority: undefined })}>
                Keine
              </button>
              {([1, 2, 3] as Priority[]).map((p) => (
                <button key={p} type="button" aria-pressed={card.priority === p} className={card.priority === p ? `on prio-on-${p}` : ''} onClick={() => void updateCard(card, { priority: p })}>
                  {PRIORITY_LABEL[p]}
                </button>
              ))}
            </div>
          </div>

          <div className="prop">
            <span className="prop-label">Deadline</span>
            <div className="due-row">
              <input type="date" value={card.due ?? ''} aria-label="Datum" onChange={(e) => void updateCard(card, { due: e.target.value || undefined })} />
              {card.due && <input type="time" value={card.time ?? ''} aria-label="Uhrzeit (optional)" onChange={(e) => void updateCard(card, { time: e.target.value || undefined })} />}
              {card.due && (
                <button type="button" className="icon-button ghost" aria-label="Deadline entfernen" title="Deadline entfernen" onClick={() => void updateCard(card, { due: undefined })}>
                  <Icon name="close" size={18} />
                </button>
              )}
            </div>
            {card.due && state && (
              <label className={`check-field due-check due-text-${state}`}>
                <input type="checkbox" checked={!!card.done} onChange={(e) => void updateCard(card, { done: e.target.checked ? true : undefined })} />
                <span>
                  {card.done ? 'Erledigt' : state === 'late' ? 'Überfällig' : state === 'today' ? 'Heute fällig' : 'Fällig'} · {formatDayLong(card.due)}
                  {card.time && `, ${card.time} Uhr`}
                </span>
              </label>
            )}
          </div>
        </div>

        <div className="prop">
          <span className="prop-label">Labels</span>
          <div className="label-toggles">
            {(board?.labels ?? []).map((label) => {
              const on = !!card.labels?.includes(label.id)
              return (
                <button
                  key={label.id}
                  type="button"
                  className={`label-toggle${on ? ' on' : ''}`}
                  style={{ '--label': label.color } as CSSProperties}
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? (card.labels ?? []).filter((id) => id !== label.id) : [...(card.labels ?? []), label.id]
                    void updateCard(card, { labels: next.length ? next : undefined })
                  }}
                >
                  {on && <Icon name="check" size={14} />}
                  {label.name || '\u00a0'}
                </button>
              )
            })}
            <button type="button" className="ghost small-button" onClick={() => setEditLabels(true)}>
              <Icon name={board?.labels?.length ? 'edit' : 'plus'} size={15} />
              {board?.labels?.length ? 'Bearbeiten' : 'Labels anlegen'}
            </button>
          </div>
        </div>

        <section className="card-section">
          <div className="section-head">
            <h3>
              <Icon name="text" size={18} /> Beschreibung
            </h3>
            {!editingText && (
              <button type="button" className="ghost small-button" onClick={() => setEditingText(true)}>
                Bearbeiten
              </button>
            )}
          </div>
          {editingText ? (
            <textarea
              className="card-text"
              data-field="text"
              value={text}
              autoFocus={!!card.text}
              placeholder="Notizen, Links, Schritte … **fett**, *kursiv*, - Liste, # Überschrift"
              aria-label="Beschreibung"
              onChange={(e) => setText(e.target.value)}
              onBlur={() => {
                saveText()
                if (text.trim()) setEditingText(false)
              }}
              ref={(el) => autosize(el, 120)}
              onInput={(e) => autosize(e.currentTarget, 120)}
            />
          ) : (
            <div className="card-text-view" onClick={(e) => !(e.target as HTMLElement).closest('a') && setEditingText(true)}>
              {renderMarkdown(text)}
            </div>
          )}
        </section>

        <Checklist card={card} />

        <section className="card-section">
          <div className="section-head">
            <h3>
              <Icon name="image" size={18} /> Bilder
            </h3>
            <button type="button" className="small-button" onClick={() => fileInput.current?.click()}>
              <Icon name="plus" size={16} /> Bild anhängen
            </button>
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e: ChangeEvent<HTMLInputElement>) => {
              void addFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }} />
          </div>
          {(card.images?.length ?? 0) === 0 && busy === 0 && (
            <button type="button" className="image-drop" onClick={() => fileInput.current?.click()}>
              <Icon name="image" size={26} />
              <span>Bild auswählen, hierher ziehen oder einen Screenshot mit <kbd>Strg</kbd>+<kbd>V</kbd> einfügen.</span>
            </button>
          )}
          {((card.images?.length ?? 0) > 0 || busy > 0) && (
            <ul className="image-grid">
              {card.images?.map((image) => (
                <ImageThumb key={image.id} image={image} isCover={cover?.id === image.id} onOpen={() => setViewing(image)} />
              ))}
              {Array.from({ length: busy }, (_, i) => (
                <li key={`busy-${i}`} className="thumb thumb-busy" aria-label="Bild wird vorbereitet">
                  <span className="spinner" />
                </li>
              ))}
            </ul>
          )}
          {problem && (
            <p className="status-error" role="alert">
              {problem}
            </p>
          )}
        </section>

        <div className="card-footer">
          <label className="move-board">
            <Icon name="move" size={16} />
            <select value={card.boardId} aria-label="Auf ein anderes Board verschieben" onChange={(e) => moveToBoard(e.target.value)} disabled={!!card.archived}>
              {data.boards.map((b) => (
                <option key={b.id} value={b.id} disabled={!data.lists.some((l) => l.boardId === b.id)}>
                  {b.id === card.boardId ? `Board: ${b.name}` : `→ ${b.name}`}
                </option>
              ))}
            </select>
          </label>
          <span className="footer-spacer" />
          <button type="button" onClick={(e) => setSendMenu(e.currentTarget)}>
            <Icon name="share" size={17} /> Senden an
          </button>
          {!card.archived && (
            <button
              type="button"
              onClick={async () => {
                const copy = await copyCard(card, live)
                offerUndo('Karte kopiert', { cards: [{ id: copy.id, createdAt: copy.createdAt, deleted: true, updatedAt: copy.updatedAt } as Card] })
              }}
            >
              <Icon name="copy" size={17} /> Kopieren
            </button>
          )}
          {!card.archived && (
            <button
              type="button"
              onClick={() => {
                close()
                void undoable('Karte archiviert', { cards: [card] }, () => archiveCard(card))
              }}
            >
              <Icon name="archive" size={17} /> Archivieren
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => {
              onClose()
              void undoable(`„${card.title}“ gelöscht`, { cards: [card] }, () => deleteCard(card))
            }}
          >
            <Icon name="trash" size={17} /> Löschen
          </button>
        </div>
        <p className="muted small card-created">Erstellt am {new Date(card.createdAt).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}</p>

        {dropping && (
          <div className="drop-overlay" aria-hidden="true">
            <Icon name="image" size={30} />
            Loslassen zum Anhängen
          </div>
        )}
      </div>

      {sendMenu && (
        <Menu
          anchor={sendMenu}
          onClose={() => setSendMenu(null)}
          items={[
            { icon: 'check', label: 'Aufgaben-App', onSelect: () => window.open(tasksAppUrl(card), '_blank', 'noopener') },
            ...(card.due
              ? [
                  { icon: 'today' as const, label: 'Google Kalender', onSelect: () => window.open(googleCalendarUrl(card), '_blank', 'noopener') },
                  { icon: 'calendarPlus' as const, label: 'Kalenderdatei (.ics)', onSelect: () => downloadIcs(card) },
                ]
              : []),
          ]}
        >
          {!card.due && <p className="muted small menu-note">Für den Kalender braucht die Karte eine Deadline.</p>}
        </Menu>
      )}
      {editLabels && board && <LabelsDialog board={board} onClose={() => setEditLabels(false)} />}
      {viewing && (
        <Lightbox
          image={viewing}
          isCover={cover?.id === viewing.id}
          onCover={() => void updateCard(card, { cover: cover?.id === viewing.id ? 'none' : viewing.id })}
          onDelete={() => {
            void undoable('Bild entfernt', { cards: [card] }, () => removeImage(card, viewing.id))
            setViewing(null)
          }}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

function autosize(element: HTMLTextAreaElement | null, min = 0) {
  if (!element) return
  element.style.height = 'auto'
  element.style.height = `${Math.max(min, element.scrollHeight + 2)}px`
}

function ImageThumb({ image, isCover, onOpen }: { image: Attachment; isCover: boolean; onOpen: () => void }) {
  const url = useImageUrl(image.id)
  return (
    <li className="thumb">
      <button type="button" onClick={onOpen} aria-label={`Bild ${image.name} ansehen`}>
        {url ? <img src={url} alt="" /> : <span className="thumb-wait">Wird geladen …</span>}
      </button>
      {isCover && <span className="thumb-badge">Titelbild</span>}
    </li>
  )
}

function Lightbox({ image, isCover, onCover, onDelete, onClose }: { image: Attachment; isCover: boolean; onCover: () => void; onDelete: () => void; onClose: () => void }) {
  const url = useImageUrl(image.id)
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
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={image.name} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lightbox-bar">
        <span className="lightbox-name">{image.name}</span>
        <button type="button" onClick={onCover}>
          {isCover ? 'Kein Titelbild' : 'Als Titelbild'}
        </button>
        {url && (
          <a className="button-link" href={url} download={image.name.includes('.') ? image.name : `${image.name}.${image.type.split('/')[1]}`}>
            Herunterladen
          </a>
        )}
        <button type="button" className="danger" onClick={onDelete}>
          <Icon name="trash" size={17} /> Entfernen
        </button>
        <button type="button" className="icon-button" aria-label="Schließen" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      {url ? <img src={url} alt={image.name} onMouseDown={(e) => e.stopPropagation()} /> : <p className="muted">Das Bild ist noch nicht auf diesem Gerät. Es kommt mit der nächsten Synchronisation.</p>}
    </div>
  )
}
