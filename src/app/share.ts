/**
 * Text shared from another app (Android share menu → „Kanban“). The manifest's share_target
 * opens the app as ./?title=…&text=…&url=…; it is read once and taken from the address.
 */
let shared: string | null | undefined

export function takeShared(): string | null {
  if (shared !== undefined) return shared
  const params = new URLSearchParams(window.location.search)
  const parts = ['title', 'text', 'url'].map((key) => params.get(key)?.trim() ?? '').filter(Boolean)
  // Many apps put the link into both text and url.
  const unique = parts.filter((part, index) => !parts.some((other, j) => j !== index && other.includes(part) && (other !== part || j < index)))
  shared = unique.length ? unique.join(' ') : null
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
  return shared
}
