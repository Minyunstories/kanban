import { useEffect, useRef } from 'react'

/** Single-key shortcuts on a large screen; ignored while typing or in a window. */
export function useKeys(keys: Record<string, () => void>, active = true): void {
  const ref = useRef(keys)
  ref.current = keys
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"]')) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const action = ref.current[event.key] ?? ref.current[event.key.toLowerCase()]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

export const NEW_CARD_EVENT = 'kb:new-card'

export const SHORTCUTS: [string, string][] = [
  ['H', 'Übersicht'],
  ['D', 'Fällige Karten'],
  ['N', 'Neues Board (Übersicht) oder neue Karte in der ersten Liste (Board)'],
  ['G', 'Neue Gruppe (Übersicht)'],
  ['L', 'Neue Liste (Board)'],
  ['/', 'Karten filtern (Board)'],
  ['E', 'Board bearbeiten (Board)'],
  ['Strg+V', 'Screenshot in die offene Karte einfügen'],
  ['Strg+Z', 'Letztes Löschen, Archivieren oder Verschieben rückgängig'],
  ['Esc', 'Karte oder Fenster schließen'],
  ['?', 'Diese Übersicht'],
]
