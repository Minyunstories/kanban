const KEY = 'kb.recent'
const LIMIT = 6

/** Boards opened on this device, newest first. Only for „Zuletzt geöffnet“, so it stays in this browser. */
export function recentBoards(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function rememberBoard(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...recentBoards().filter((x) => x !== id)].slice(0, LIMIT)))
  } catch {
    // Without storage there is simply no list.
  }
}
