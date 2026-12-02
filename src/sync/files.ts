import type { Base, Board, Card, Group, List } from '../model/types'

export interface AllRecords {
  groups: Group[]
  boards: Board[]
  lists: List[]
  cards: Card[]
}

export type StoreName = keyof AllRecords
export const RECORD_STORES: StoreName[] = ['groups', 'boards', 'lists', 'cards']

export const MARKER_PATH = 'kanban/.minyunkanban.json'
const GROUPS_PATH = 'kanban/gruppen.json'
const BOARDS_PATH = 'kanban/boards.json'
const LISTS_PATH = 'kanban/listen.json'
const CARD_FILE = /^kanban\/karten\/\d{4}-\d{2}\.json$/
const IMAGE_FILE = /^kanban\/bilder\/([A-Za-z0-9-]+)\.(jpg|png|webp|gif)$/

function storeOf(path: string): StoreName | null {
  if (path === GROUPS_PATH) return 'groups'
  if (path === BOARDS_PATH) return 'boards'
  if (path === LISTS_PATH) return 'lists'
  if (CARD_FILE.test(path)) return 'cards'
  return null
}

/** Record files the app manages. Images and everything else are handled apart or left alone. */
export function classifyPath(path: string): boolean {
  return storeOf(path) !== null
}

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }

export function imagePath(id: string, type: string): string {
  return `kanban/bilder/${id}.${EXTENSION[type] ?? 'jpg'}`
}

/** The image id of a path in kanban/bilder/, or null. */
export function imageIdOf(path: string): string | null {
  return IMAGE_FILE.exec(path)?.[1] ?? null
}

/** JSON with sorted keys: the same record always gives the same text. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** The newer record wins. On equal time the larger text wins, so every device decides alike. */
export function mergeRecord<T extends Base>(mine: T | undefined, theirs: T): T
export function mergeRecord<T extends Base>(mine: T, theirs: T | undefined): T
export function mergeRecord<T extends Base>(mine: T | undefined, theirs: T | undefined): T {
  if (!mine) return theirs!
  if (!theirs) return mine
  if (mine.updatedAt !== theirs.updatedAt) return mine.updatedAt > theirs.updatedAt ? mine : theirs
  return stableJson(mine) >= stableJson(theirs) ? mine : theirs
}

function byId(a: Base, b: Base): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function listFile(records: Base[]): string {
  if (records.length === 0) return '[]\n'
  return `[\n${records.map((r) => `  ${stableJson(r)}`).join(',\n')}\n]\n`
}

/** Cards are stored by the month they were made in, so a file never grows without end. */
function monthOf(card: Card): string {
  return /^\d{4}-\d{2}/.test(card.createdAt ?? '') ? card.createdAt.slice(0, 7) : '0000-00'
}

export function recordsToFiles(all: AllRecords): Map<string, string> {
  const files = new Map<string, string>()
  if (all.groups.length > 0) files.set(GROUPS_PATH, listFile([...all.groups].sort(byId)))
  if (all.boards.length > 0) files.set(BOARDS_PATH, listFile([...all.boards].sort(byId)))
  if (all.lists.length > 0) files.set(LISTS_PATH, listFile([...all.lists].sort(byId)))
  const months = new Map<string, Card[]>()
  for (const card of all.cards) {
    const month = monthOf(card)
    const list = months.get(month)
    if (list) list.push(card)
    else months.set(month, [card])
  }
  for (const [month, records] of months) files.set(`kanban/karten/${month}.json`, listFile(records.sort(byId)))
  return files
}

function isRecord(value: unknown): value is Base {
  const r = value as Base | null
  return !!r && typeof r === 'object' && typeof r.id === 'string' && r.id !== '' && typeof r.updatedAt === 'string'
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function isValid(store: StoreName, r: Base): boolean {
  const x = r as unknown as Record<string, unknown>
  if (r.deleted) return store !== 'cards' || typeof x.createdAt === 'string'
  if (store === 'groups') return typeof x.name === 'string'
  if (store === 'boards') return typeof x.name === 'string' && typeof x.color === 'string'
  if (store === 'lists') return typeof x.name === 'string' && typeof x.boardId === 'string'
  if (typeof x.createdAt !== 'string' || typeof x.title !== 'string') return false
  if (typeof x.boardId !== 'string' || typeof x.listId !== 'string') return false
  if (x.due !== undefined && !(typeof x.due === 'string' && DAY.test(x.due))) return false
  if (x.time !== undefined && !(typeof x.time === 'string' && /^\d{2}:\d{2}$/.test(x.time))) return false
  if (x.images !== undefined && !Array.isArray(x.images)) return false
  return true
}

export function filesToRecords(files: Map<string, string>): AllRecords & { unreadable: string[] } {
  const result: AllRecords & { unreadable: string[] } = { groups: [], boards: [], lists: [], cards: [], unreadable: [] }
  for (const [path, text] of files) {
    const store = storeOf(path)
    if (!store) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      result.unreadable.push(path)
      continue
    }
    if (!Array.isArray(parsed)) {
      result.unreadable.push(path)
      continue
    }
    for (const item of parsed) {
      if (!isRecord(item) || !isValid(store, item)) continue
      ;(result[store] as Base[]).push(item)
    }
  }
  return result
}
