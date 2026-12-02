import { useEffect, useState } from 'react'
import { putMany } from '../storage/db'
import type { AllRecords } from '../sync/files'
import { Icon } from './Icon'
import './undo.css'

interface Offer {
  id: number
  message: string
  /** The records as they were before. Saving them again (as the newest change) brings them back. */
  before: Partial<AllRecords>
}

let current: Offer | null = null
let counter = 0
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

/** Shows „Rückgängig“ for a few seconds. */
export function offerUndo(message: string, before: Partial<AllRecords>): void {
  current = { id: ++counter, message, before }
  notify()
}

/** Runs a change and offers to take it back. `before` are the records it touches, as they are now. */
export async function undoable(message: string, before: Partial<AllRecords>, change: () => Promise<unknown>): Promise<void> {
  const copy = Object.fromEntries(Object.entries(before).map(([store, records]) => [store, records.map((r) => ({ ...r }))])) as Partial<AllRecords>
  await change()
  offerUndo(message, copy)
}

async function undo(offer: Offer) {
  if (current?.id === offer.id) current = null
  notify()
  await putMany(offer.before)
}

const SHOW_MS = 7000

export function UndoToast() {
  const [offer, setOffer] = useState<Offer | null>(current)
  useEffect(() => {
    const update = () => setOffer(current)
    listeners.add(update)
    return () => void listeners.delete(update)
  }, [])
  useEffect(() => {
    if (!offer) return
    const timer = setTimeout(() => {
      if (current?.id === offer.id) {
        current = null
        notify()
      }
    }, SHOW_MS)
    // Ctrl+Z takes it back, outside text fields.
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' || event.shiftKey) return
      if ((event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
      event.preventDefault()
      void undo(offer)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  }, [offer])
  if (!offer) return null
  return (
    <div className="undo-toast" role="status" key={offer.id}>
      <span>{offer.message}</span>
      <button type="button" onClick={() => void undo(offer)}>
        <Icon name="restore" size={16} /> Rückgängig
      </button>
      <button
        type="button"
        className="icon-button ghost"
        aria-label="Hinweis schließen"
        onClick={() => {
          current = null
          notify()
        }}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  )
}
