import { BOARD_COLORS, LABEL_COLORS, type Board, type Card, type CheckItem, type Group, type Label, type List, type Priority } from '../model/types'
import { parseImport, planImport } from '../lib/importBoard'
import type { AllRecords } from '../sync/files'

/**
 * What Claude can do on the boards (see claude/README.md). Every operation reads the records, decides
 * the changed ones (updatedAt left empty: remote.ts stamps them) and says what it did. Nothing here
 * touches the network, so it is tested like the rest of the app.
 */

export class ApiError extends Error {}

export interface OpResult {
  changes: Partial<AllRecords>
  /** What the caller is told (printed as JSON). */
  result: unknown
}

export const STARTER_LISTS = ['Zu erledigen', 'In Arbeit', 'Erledigt']

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/
const COLOR = /^#[0-9a-f]{6}$/i

const newId = () => crypto.randomUUID()
const lower = (text: string) => text.trim().toLowerCase()
const byOrder = <T extends { order: number; id: string }>(a: T, b: T) => a.order - b.order || (a.id < b.id ? -1 : 1)
const endOf = (siblings: { order: number }[]) => (siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 1)
const topOf = (siblings: { order: number }[]) => (siblings.length ? Math.min(...siblings.map((s) => s.order)) - 1 : 1)

function pick<T>(items: T[], ref: string, what: string, tests: ((item: T, ref: string) => boolean)[], describe: (item: T) => string): T {
  for (const test of tests) {
    const found = items.filter((item) => test(item, ref))
    if (found.length === 1) return found[0]
    if (found.length > 1) throw new ApiError(`${what} „${ref}“ ist nicht eindeutig: ${found.map(describe).join(', ')}`)
  }
  throw new ApiError(`${what} „${ref}“ nicht gefunden.${items.length ? ` Vorhanden: ${items.slice(0, 40).map(describe).join(', ')}` : ''}`)
}

/* Finding things */

export function liveBoards(data: AllRecords): Board[] {
  return data.boards.filter((b) => !b.deleted)
}

/** A board by id, project key (e.g. „github:Minyunstories/MyGame“) or name. */
export function findBoard(data: AllRecords, ref: string): Board {
  return pick(
    liveBoards(data),
    ref,
    'Board',
    [(b, r) => b.id === r, (b, r) => !!b.importKey && lower(b.importKey) === lower(r), (b, r) => lower(b.name) === lower(r)],
    (b) => `${b.name}${b.importKey ? ` (${b.importKey})` : ''}`,
  )
}

export function boardLists(data: AllRecords, board: Board): List[] {
  return data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort(byOrder)
}

/** A list of the board by id or name. */
export function findList(data: AllRecords, board: Board, ref: string): List {
  return pick(boardLists(data, board), ref, 'Liste', [(l, r) => l.id === r, (l, r) => lower(l.name) === lower(r)], (l) => l.name)
}

export function boardCards(data: AllRecords, board: Board): Card[] {
  return data.cards.filter((c) => c.boardId === board.id && !c.deleted)
}

/** A card of the board by id, key, exact title or a unique part of its title. */
export function findCard(data: AllRecords, board: Board, ref: string): Card {
  const cards = boardCards(data, board)
  const open = cards.filter((c) => !c.archived)
  const tests: ((c: Card, r: string) => boolean)[] = [
    (c, r) => c.id === r,
    (c, r) => !!c.importKey && lower(c.importKey) === lower(r),
    (c, r) => lower(c.title) === lower(r),
    (c, r) => lower(c.title).includes(lower(r)),
  ]
  try {
    return pick(open, ref, 'Karte', tests, (c) => c.title)
  } catch (error) {
    // Archived cards only when nothing on the board matches.
    try {
      return pick(cards.filter((c) => c.archived), ref, 'Karte', tests, (c) => c.title)
    } catch {
      throw error
    }
  }
}

/* Reading */

const PRIORITY_NAME: Record<Priority, string> = { 1: 'hoch', 2: 'mittel', 3: 'niedrig' }

export function describeBoards(data: AllRecords) {
  const groups = new Map(data.groups.filter((g) => !g.deleted).map((g) => [g.id, g.name]))
  return liveBoards(data)
    .filter((b) => !b.template)
    .sort((a, b) => (groups.get(a.groupId ?? '') ?? '').localeCompare(groups.get(b.groupId ?? '') ?? '', 'de') || byOrder(a, b))
    .map((b) => ({
      id: b.id,
      name: b.name,
      ...(b.groupId && groups.has(b.groupId) ? { group: groups.get(b.groupId) } : {}),
      ...(b.importKey ? { key: b.importKey } : {}),
      openCards: data.cards.filter((c) => c.boardId === b.id && !c.deleted && !c.archived).length,
    }))
}

function describeCard(card: Card, board: Board, lists?: Map<string, string>) {
  const labelName = new Map((board.labels ?? []).map((l) => [l.id, l.name || l.color]))
  return {
    id: card.id,
    ...(card.importKey ? { key: card.importKey } : {}),
    title: card.title,
    ...(lists ? { list: lists.get(card.listId) ?? '?' } : {}),
    ...(card.text ? { text: card.text } : {}),
    ...(card.priority ? { priority: PRIORITY_NAME[card.priority] } : {}),
    ...(card.due ? { due: card.due + (card.time ? ` ${card.time}` : '') + (card.done ? ' (erledigt)' : '') } : {}),
    ...(card.labels?.length ? { labels: card.labels.map((id) => labelName.get(id)).filter(Boolean) } : {}),
    ...(card.checklist?.length ? { checklist: card.checklist.map((i) => `[${i.done ? 'x' : ' '}] ${i.text}`) } : {}),
    ...(card.images?.length ? { images: card.images.length } : {}),
    ...(card.archived ? { archived: true } : {}),
    updatedAt: card.updatedAt,
  }
}

export function describeBoard(data: AllRecords, board: Board, options: { archived?: boolean } = {}) {
  const cards = boardCards(data, board)
  return {
    id: board.id,
    name: board.name,
    ...(board.importKey ? { key: board.importKey } : {}),
    labels: (board.labels ?? []).map((l) => l.name || l.color),
    lists: boardLists(data, board).map((list) => ({
      name: list.name,
      ...(list.limit ? { limit: list.limit } : {}),
      cards: cards
        .filter((c) => c.listId === list.id && !c.archived)
        .sort(byOrder)
        .map((c) => describeCard(c, board)),
    })),
    ...(options.archived ? { archived: cards.filter((c) => c.archived).map((c) => describeCard(c, board)) } : {}),
  }
}

export function describeOneCard(data: AllRecords, board: Board, card: Card) {
  return describeCard(card, board, new Map(boardLists(data, board).map((l) => [l.id, l.name])))
}

/* Values */

export function priorityOf(value: string): Priority | undefined {
  const word = lower(value)
  if (['1', 'hoch', 'high', 'p1'].includes(word)) return 1
  if (['2', 'mittel', 'medium', 'p2'].includes(word)) return 2
  if (['3', 'niedrig', 'low', 'p3'].includes(word)) return 3
  if (['', '0', 'none', 'keine'].includes(word)) return undefined
  throw new ApiError(`Unbekannte Priorität „${value}“ (1/hoch, 2/mittel, 3/niedrig oder none).`)
}

function checkDue(due: string) {
  if (!DAY.test(due) || Number.isNaN(Date.parse(due))) throw new ApiError(`Deadline „${due}“ ist kein Datum im Format JJJJ-MM-TT.`)
}

/** Label ids for names; missing labels are added to the board (returned board is then changed). */
function labelIds(board: Board, names: string[]): { ids: string[]; board: Board } {
  const labels: Label[] = [...(board.labels ?? [])]
  let changed = false
  const ids = names.map((name) => {
    let label = labels.find((l) => lower(l.name) === lower(name))
    if (!label) {
      label = { id: newId(), name: name.trim(), color: LABEL_COLORS[labels.length % LABEL_COLORS.length] }
      labels.push(label)
      changed = true
    }
    return label.id
  })
  return { ids: [...new Set(ids)], board: changed ? { ...board, labels } : board }
}

/* Writing */

export interface CardInput {
  list?: string
  title?: string
  text?: string
  /** Added below the text, as a new paragraph. */
  appendText?: string
  /** A word or number; 'none' removes it. */
  priority?: string
  /** YYYY-MM-DD; 'none' removes it (and the time). */
  due?: string
  /** HH:MM; 'none' removes it. */
  time?: string
  /** Deadline met. */
  done?: boolean
  /** Replace all labels. */
  labels?: string[]
  addLabels?: string[]
  removeLabels?: string[]
  /** New checklist items (open). */
  check?: string[]
  /** Items marked done (added when missing). */
  tick?: string[]
  untick?: string[]
  key?: string
  /** At the top of the list instead of the end. */
  top?: boolean
  archive?: boolean
  restore?: boolean
}

function applyInput(card: Card, input: CardInput, board: Board, data: AllRecords): { card: Card; board: Board } {
  const next: Card = { ...card }
  if (input.title !== undefined) {
    if (!input.title.trim()) throw new ApiError('Der Titel darf nicht leer sein.')
    next.title = input.title.trim().slice(0, 500)
  }
  if (input.text !== undefined) next.text = input.text.trim() || undefined
  if (input.appendText?.trim()) next.text = next.text ? `${next.text.trimEnd()}\n\n${input.appendText.trim()}` : input.appendText.trim()
  if (input.priority !== undefined) next.priority = priorityOf(input.priority)
  if (input.due !== undefined) {
    if (lower(input.due) === 'none' || !input.due.trim()) next.due = undefined
    else {
      checkDue(input.due.trim())
      next.due = input.due.trim()
    }
  }
  if (input.time !== undefined) {
    if (lower(input.time) === 'none' || !input.time.trim()) next.time = undefined
    else if (!TIME.test(input.time.trim())) throw new ApiError(`Uhrzeit „${input.time}“ ist nicht im Format HH:MM.`)
    else next.time = input.time.trim()
  }
  if (input.done !== undefined) next.done = input.done ? true : undefined
  if (next.time && !next.due) throw new ApiError('Eine Uhrzeit geht nur zusammen mit einer Deadline (--due).')
  if (!next.due) {
    next.time = undefined
    next.done = undefined
  }

  let nextBoard = board
  if (input.labels || input.addLabels || input.removeLabels) {
    let ids = next.labels ?? []
    if (input.labels) {
      const made = labelIds(nextBoard, input.labels)
      ids = made.ids
      nextBoard = made.board
    }
    if (input.addLabels) {
      const made = labelIds(nextBoard, input.addLabels)
      ids = [...new Set([...ids, ...made.ids])]
      nextBoard = made.board
    }
    if (input.removeLabels) {
      const gone = new Set((nextBoard.labels ?? []).filter((l) => input.removeLabels!.some((n) => lower(n) === lower(l.name))).map((l) => l.id))
      ids = ids.filter((id) => !gone.has(id))
    }
    next.labels = ids.length ? ids : undefined
  }

  if (input.check || input.tick || input.untick) {
    const items: CheckItem[] = [...(next.checklist ?? [])].map((i) => ({ ...i }))
    const find = (text: string) => items.find((i) => lower(i.text) === lower(text))
    for (const text of input.check ?? []) if (text.trim() && !find(text)) items.push({ id: newId(), text: text.trim() })
    for (const text of input.tick ?? []) {
      const item = find(text)
      if (item) item.done = true
      else if (text.trim()) items.push({ id: newId(), text: text.trim(), done: true })
    }
    for (const text of input.untick ?? []) {
      const item = find(text)
      if (!item) throw new ApiError(`Checklisten-Punkt „${text}“ nicht gefunden.`)
      delete item.done
    }
    next.checklist = items.length ? items : undefined
  }

  if (input.key !== undefined) next.importKey = input.key.trim() || undefined

  const wasArchived = !!card.archived
  if (input.archive) next.archived = true
  if (input.restore) next.archived = undefined
  const list = input.list ? findList(data, board, input.list) : undefined
  if ((list && list.id !== card.listId) || (wasArchived && !next.archived) || input.top) {
    const target = list ?? boardLists(data, board).find((l) => l.id === card.listId) ?? boardLists(data, board)[0]
    if (!target) throw new ApiError('Das Board hat keine Liste.')
    const siblings = data.cards.filter((c) => c.listId === target.id && !c.deleted && !c.archived && c.id !== card.id)
    next.listId = target.id
    next.order = input.top ? topOf(siblings) : endOf(siblings)
  }

  for (const key of Object.keys(next) as (keyof Card)[]) if (next[key] === undefined) delete next[key]
  return { card: next, board: nextBoard }
}

function same(a: object, b: object): boolean {
  return JSON.stringify({ ...a, updatedAt: '' }) === JSON.stringify({ ...b, updatedAt: '' })
}

export function addCard(data: AllRecords, boardRef: string, input: CardInput & { title: string }): OpResult {
  const board = findBoard(data, boardRef)
  const lists = boardLists(data, board)
  const list = input.list ? findList(data, board, input.list) : lists[0]
  if (!list) throw new ApiError('Das Board hat keine Liste.')
  if (!input.title?.trim()) throw new ApiError('Die Karte braucht einen Titel (--title).')
  if (input.key) {
    const taken = boardCards(data, board).find((c) => c.importKey && lower(c.importKey) === lower(input.key!))
    if (taken) throw new ApiError(`Es gibt schon eine Karte mit dem Schlüssel „${input.key}“: „${taken.title}“. Ändere sie mit update.`)
  }
  const siblings = data.cards.filter((c) => c.listId === list.id && !c.deleted && !c.archived)
  const blank: Card = {
    id: newId(),
    createdAt: new Date().toISOString(),
    boardId: board.id,
    listId: list.id,
    title: input.title.trim(),
    order: input.top ? topOf(siblings) : endOf(siblings),
    updatedAt: '',
  }
  const { card, board: nextBoard } = applyInput(blank, { ...input, list: undefined, top: undefined, archive: undefined, restore: undefined }, board, data)
  return {
    changes: { cards: [card], ...(nextBoard !== board ? { boards: [nextBoard] } : {}) },
    result: { added: describeOneCard({ ...data, cards: [...data.cards, card] }, nextBoard, card), board: board.name },
  }
}

export function updateCard(data: AllRecords, boardRef: string, cardRef: string, input: CardInput): OpResult {
  const board = findBoard(data, boardRef)
  const card = findCard(data, board, cardRef)
  const { card: next, board: nextBoard } = applyInput(card, input, board, data)
  const changed = !same(next, card)
  return {
    changes: { ...(changed ? { cards: [next] } : {}), ...(nextBoard !== board ? { boards: [nextBoard] } : {}) },
    result: { [changed ? 'updated' : 'unchanged']: describeOneCard({ ...data, cards: data.cards.map((c) => (c.id === next.id ? next : c)) }, nextBoard, next), board: board.name },
  }
}

export function addList(data: AllRecords, boardRef: string, name: string, options: { limit?: number } = {}): OpResult {
  const board = findBoard(data, boardRef)
  if (!name?.trim()) throw new ApiError('Die Liste braucht einen Namen (--name).')
  const lists = boardLists(data, board)
  const existing = lists.find((l) => lower(l.name) === lower(name))
  if (existing) return { changes: {}, result: { exists: existing.name, board: board.name } }
  const list: List = { id: newId(), boardId: board.id, name: name.trim(), order: endOf(lists), updatedAt: '' }
  if (options.limit && options.limit > 0) list.limit = Math.round(options.limit)
  return { changes: { lists: [list] }, result: { addedList: list.name, board: board.name } }
}

export function createBoard(data: AllRecords, input: { name: string; group?: string; key?: string; color?: string; lists?: string[] }): OpResult {
  if (!input.name?.trim()) throw new ApiError('Das Board braucht einen Namen (--name).')
  if (input.key) {
    const taken = liveBoards(data).find((b) => b.importKey && lower(b.importKey) === lower(input.key!))
    if (taken) throw new ApiError(`Für „${input.key}“ gibt es schon das Board „${taken.name}“.`)
  }
  if (input.color && !COLOR.test(input.color)) throw new ApiError(`Farbe „${input.color}“ ist nicht im Format #rrggbb.`)
  const changes: AllRecords = { groups: [], boards: [], lists: [], cards: [] }
  let groupId: string | undefined
  if (input.group?.trim()) {
    const group = data.groups.find((g) => !g.deleted && lower(g.name) === lower(input.group!))
    if (group) groupId = group.id
    else {
      const made: Group = { id: newId(), name: input.group.trim(), order: endOf(data.groups.filter((g) => !g.deleted)), updatedAt: '' }
      changes.groups.push(made)
      groupId = made.id
    }
  }
  const live = liveBoards(data)
  const board: Board = {
    id: newId(),
    createdAt: new Date().toISOString(),
    name: input.name.trim(),
    order: endOf(live.filter((b) => (b.groupId ?? '') === (groupId ?? ''))),
    color: input.color ?? BOARD_COLORS[live.length % BOARD_COLORS.length],
    updatedAt: '',
  }
  if (groupId) board.groupId = groupId
  if (input.key?.trim()) board.importKey = input.key.trim()
  changes.boards.push(board)
  const names = input.lists?.length ? input.lists : STARTER_LISTS
  names.forEach((name, index) => changes.lists.push({ id: newId(), boardId: board.id, name: name.trim(), order: index + 1, updatedAt: '' }))
  return { changes, result: { createdBoard: board.name, id: board.id, ...(board.importKey ? { key: board.importKey } : {}), lists: names } }
}

/** The import format of the app (src/lib/importBoard.ts): a whole project state at once. */
export function importProject(data: AllRecords, text: string, boardRef?: string): OpResult {
  let plan
  try {
    plan = parseImport(text)
  } catch (error) {
    throw new ApiError((error as Error).message)
  }
  let target: Board | undefined
  if (boardRef) target = findBoard(data, boardRef)
  else if (plan.key) target = liveBoards(data).find((b) => b.importKey && lower(b.importKey) === lower(plan.key!))
  const outcome = planImport(plan, data, target)
  const changes: Partial<AllRecords> = {}
  for (const store of ['groups', 'boards', 'lists', 'cards'] as const) {
    const records = outcome.changes[store].filter((r) => {
      const old = (data[store] as { id: string }[]).find((o) => o.id === r.id)
      return !old || !same(old, r)
    })
    if (records.length) (changes as Record<string, unknown>)[store] = records
  }
  return {
    changes,
    result: {
      board: outcome.board.name,
      [target ? 'updatedBoard' : 'createdBoard']: true,
      created: outcome.created,
      updated: outcome.updated,
      moved: outcome.moved,
      archived: outcome.archived,
      newLists: outcome.newLists,
    },
  }
}
