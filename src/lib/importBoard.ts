import { BOARD_COLORS, LABEL_COLORS, type Board, type Card, type CheckItem, type Label, type List, type Priority } from '../model/types'
import { putMany } from '../storage/db'
import { byOrder, newId } from '../storage/records'
import type { AllRecords } from '../sync/files'

/**
 * The import format („kanban“: 1). A Claude session writes it for a code project; the app turns it
 * into a board, and a later import with the same project key updates that board.
 *
 * {
 *   "kanban": 1,
 *   "project": { "key": "github:Minyunstories/MyGame", "name": "MyGame", "group": "Gamedev", "color": "#7a4fc9" },
 *   "labels": [{ "name": "Gameplay", "color": "#5aa9ff" }],
 *   "lists": [
 *     { "name": "Erledigt", "cards": [
 *       { "key": "player-jump", "title": "Doppelsprung", "text": "Markdown …", "priority": 2, "due": "2026-12-24",
 *         "labels": ["Gameplay"], "checklist": [{ "text": "Animation", "done": true }, "Sound"] }
 *     ] }
 *   ]
 * }
 */
export interface ImportCard {
  key: string
  title: string
  text?: string
  priority?: Priority
  due?: string
  labels: string[]
  checklist: { text: string; done: boolean }[]
}

export interface ImportPlan {
  key?: string
  name: string
  group?: string
  color?: string
  summary?: string
  exportedAt?: string
  labels: { name: string; color?: string }[]
  lists: { name: string; cards: ImportCard[] }[]
}

export class ImportError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const COLOR = /^#[0-9a-f]{6}$/i

const str = (value: unknown, max = 20_000): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined)

function priorityOf(value: unknown): Priority | undefined {
  if (value === 1 || value === 2 || value === 3) return value
  const word = typeof value === 'string' ? value.toLowerCase().trim() : ''
  if (['1', 'hoch', 'high', 'p1'].includes(word)) return 1
  if (['2', 'mittel', 'medium', 'p2'].includes(word)) return 2
  if (['3', 'niedrig', 'low', 'p3'].includes(word)) return 3
  return undefined
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'karte'
  )
}

/** Reads the import text: plain JSON, also inside a ```json block or with text around it. */
export function parseImport(input: string): ImportPlan {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(input)
  let text = (fenced ? fenced[1] : input).trim()
  if (!text.startsWith('{')) {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) text = text.slice(start, end + 1)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ImportError('Das ist kein gültiges JSON. Kopiere den ganzen Block aus der Code-Session.')
  }
  const data = raw as Record<string, unknown>
  if (!data || typeof data !== 'object' || !Array.isArray(data.lists)) throw new ImportError('Es fehlen die Listen („lists“). Ist das ein Export für das Kanban-Board?')
  const project = (data.project ?? {}) as Record<string, unknown>
  const name = str(project.name, 120) ?? str(data.name, 120)
  if (!name) throw new ImportError('Es fehlt der Name des Projekts („project.name“).')
  const usedKeys = new Set<string>()
  const lists: ImportPlan['lists'] = []
  for (const rawList of data.lists as unknown[]) {
    const list = rawList as Record<string, unknown>
    const listName = str(list?.name, 120)
    if (!listName) continue
    const cards: ImportCard[] = []
    for (const rawCard of Array.isArray(list.cards) ? (list.cards as unknown[]) : []) {
      const card = (typeof rawCard === 'string' ? { title: rawCard } : rawCard) as Record<string, unknown>
      const title = str(card?.title, 500)
      if (!title) continue
      let key = str(card.key, 120) ?? slug(title)
      while (usedKeys.has(key)) key = `${key}-2`
      usedKeys.add(key)
      const checklist = (Array.isArray(card.checklist) ? (card.checklist as unknown[]) : [])
        .map((item) => (typeof item === 'string' ? { text: item, done: false } : { text: str((item as Record<string, unknown>)?.text, 500) ?? '', done: (item as Record<string, unknown>)?.done === true }))
        .filter((item) => item.text)
        .slice(0, 200)
      cards.push({
        key,
        title,
        text: str(card.text) ?? str(card.description),
        priority: priorityOf(card.priority),
        due: typeof card.due === 'string' && DAY.test(card.due) ? card.due : undefined,
        labels: (Array.isArray(card.labels) ? (card.labels as unknown[]) : []).map((l) => str(l, 60)).filter((l): l is string => !!l),
        checklist,
      })
    }
    const existing = lists.find((l) => l.name.toLowerCase() === listName.toLowerCase())
    if (existing) existing.cards.push(...cards)
    else lists.push({ name: listName, cards })
  }
  if (lists.length === 0) throw new ImportError('Der Export enthält keine Liste mit Namen.')
  const labelNames = new Map<string, { name: string; color?: string }>()
  for (const rawLabel of Array.isArray(data.labels) ? (data.labels as unknown[]) : []) {
    const label = (typeof rawLabel === 'string' ? { name: rawLabel } : rawLabel) as Record<string, unknown>
    const labelName = str(label?.name, 60)
    if (labelName && !labelNames.has(labelName.toLowerCase())) labelNames.set(labelName.toLowerCase(), { name: labelName, color: typeof label.color === 'string' && COLOR.test(label.color) ? label.color : undefined })
  }
  for (const list of lists) for (const card of list.cards) for (const l of card.labels) if (!labelNames.has(l.toLowerCase())) labelNames.set(l.toLowerCase(), { name: l })
  return {
    key: str(project.key, 200),
    name,
    group: str(project.group, 120),
    color: typeof project.color === 'string' && COLOR.test(project.color) ? project.color : undefined,
    summary: str(project.summary, 2000),
    exportedAt: str(data.exportedAt, 40),
    labels: [...labelNames.values()],
    lists,
  }
}

export interface ImportResult {
  board: Board
  created: number
  updated: number
  moved: number
  archived: number
  newLists: number
  /** The records as they were before, for „Rückgängig“ (new ones as tombstones). */
  before: Partial<AllRecords>
}

const now = () => new Date().toISOString()

/**
 * Builds or updates a board from an import. Cards from earlier imports are found by their key and
 * updated (moved to their new list, too); imported cards that are gone from the project are
 * archived. Cards made by hand on the board, pictures and the board's look stay as they are.
 */
export async function applyImport(plan: ImportPlan, data: AllRecords, target?: Board): Promise<ImportResult> {
  const { changes, ...result } = planImport(plan, data, target)
  await putMany(changes)
  return result
}

/** The records applyImport writes, without writing them (updatedAt left empty). Also used by the Claude API. */
export function planImport(plan: ImportPlan, data: AllRecords, target?: Board): ImportResult & { changes: AllRecords } {
  const before: Partial<AllRecords> = { groups: [], boards: [], lists: [], cards: [] }
  const changes: AllRecords = { groups: [], boards: [], lists: [], cards: [] }
  const stamp = now()

  // The group, by name; made when missing (only for a new board).
  let groupId = target?.groupId
  if (!target && plan.group) {
    const group = data.groups.find((g) => !g.deleted && g.name.toLowerCase() === plan.group!.toLowerCase())
    if (group) groupId = group.id
    else {
      const made = { id: newId(), name: plan.group, order: Math.max(0, ...data.groups.map((g) => g.order)) + 1, updatedAt: '' }
      changes.groups.push(made)
      before.groups!.push({ ...made, deleted: true })
      groupId = made.id
    }
  }

  // The board.
  const live = data.boards.filter((b) => !b.deleted)
  let board: Board
  if (target) {
    before.boards!.push(target)
    board = { ...target, importKey: plan.key ?? target.importKey }
  } else {
    board = {
      id: newId(),
      createdAt: stamp,
      name: plan.name,
      groupId,
      order: Math.max(0, ...live.filter((b) => (b.groupId ?? '') === (groupId ?? '')).map((b) => b.order)) + 1,
      color: plan.color ?? BOARD_COLORS[live.length % BOARD_COLORS.length],
      importKey: plan.key,
      updatedAt: '',
    }
    if (!board.groupId) delete board.groupId
    if (!board.importKey) delete board.importKey
    before.boards!.push({ ...board, deleted: true })
  }

  // Labels by name; new ones get a colour.
  const labels: Label[] = [...(board.labels ?? [])]
  const labelId = new Map<string, string>()
  for (const wanted of plan.labels) {
    let label = labels.find((l) => l.name.toLowerCase() === wanted.name.toLowerCase())
    if (!label) {
      label = { id: newId(), name: wanted.name, color: wanted.color ?? LABEL_COLORS[labels.length % LABEL_COLORS.length] }
      labels.push(label)
    }
    labelId.set(wanted.name.toLowerCase(), label.id)
  }
  if (labels.length) board.labels = labels
  changes.boards.push(board)

  // Lists by name, in the export's order for new ones.
  const boardLists = data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort(byOrder)
  let nextListOrder = Math.max(0, ...boardLists.map((l) => l.order)) + 1
  const listFor = new Map<string, List>()
  let newLists = 0
  for (const wanted of plan.lists) {
    let list = boardLists.find((l) => l.name.toLowerCase() === wanted.name.toLowerCase())
    if (!list) {
      list = { id: newId(), boardId: board.id, name: wanted.name, order: nextListOrder++, updatedAt: '' }
      changes.lists.push(list)
      before.lists!.push({ ...list, deleted: true })
      newLists++
    }
    listFor.set(wanted.name.toLowerCase(), list)
  }

  // Cards by key.
  const boardCards = data.cards.filter((c) => c.boardId === board.id && !c.deleted)
  const byKey = new Map(boardCards.filter((c) => c.importKey).map((c) => [c.importKey!, c]))
  const endOrder = new Map<string, number>()
  const endOf = (list: List) => {
    const current = endOrder.get(list.id) ?? Math.max(0, ...boardCards.filter((c) => c.listId === list.id && !c.archived).map((c) => c.order)) + 1
    endOrder.set(list.id, current + 1)
    return current
  }
  const importLabelIds = new Set(labelId.values())
  let created = 0
  let updated = 0
  let moved = 0
  const seen = new Set<string>()
  for (const wantedList of plan.lists) {
    const list = listFor.get(wantedList.name.toLowerCase())!
    for (const wanted of wantedList.cards) {
      seen.add(wanted.key)
      const old = byKey.get(wanted.key)
      const cardLabels = wanted.labels.map((l) => labelId.get(l.toLowerCase())).filter((id): id is string => !!id)
      const checklist: CheckItem[] = wanted.checklist.map((item) => {
        const same = old?.checklist?.find((i) => i.text === item.text)
        return { id: same?.id ?? newId(), text: item.text, ...(item.done ? { done: true as const } : {}) }
      })
      if (old) {
        // Labels set by hand that the project does not know stay.
        const keptLabels = (old.labels ?? []).filter((id) => !importLabelIds.has(id))
        const next: Card = { ...old, title: wanted.title, labels: [...new Set([...keptLabels, ...cardLabels])], checklist }
        for (const [field, value] of [['text', wanted.text], ['priority', wanted.priority], ['due', wanted.due]] as const) {
          if (value === undefined) delete (next as unknown as Record<string, unknown>)[field]
          else (next as unknown as Record<string, unknown>)[field] = value
        }
        if (!next.due) {
          delete next.time
          delete next.done
        }
        if (!next.labels?.length) delete next.labels
        if (!next.checklist?.length) delete next.checklist
        const wasArchived = !!next.archived
        delete next.archived
        if (next.listId !== list.id || wasArchived) {
          next.listId = list.id
          next.order = endOf(list)
          moved++
        }
        if (JSON.stringify({ ...next, updatedAt: '' }) !== JSON.stringify({ ...old, updatedAt: '' })) {
          changes.cards.push(next)
          before.cards!.push(old)
          updated++
        }
      } else {
        const card: Card = {
          id: newId(),
          createdAt: stamp,
          boardId: board.id,
          listId: list.id,
          title: wanted.title,
          order: endOf(list),
          importKey: wanted.key,
          updatedAt: '',
        }
        if (wanted.text) card.text = wanted.text
        if (wanted.priority) card.priority = wanted.priority
        if (wanted.due) card.due = wanted.due
        if (cardLabels.length) card.labels = cardLabels
        if (checklist.length) card.checklist = checklist
        changes.cards.push(card)
        before.cards!.push({ id: card.id, createdAt: card.createdAt, deleted: true, updatedAt: '' } as Card)
        created++
      }
    }
  }
  // Imported cards the project no longer lists go to the archive.
  let archived = 0
  for (const card of boardCards) {
    if (!card.importKey || seen.has(card.importKey) || card.archived) continue
    changes.cards.push({ ...card, archived: true })
    before.cards!.push(card)
    archived++
  }

  return { board, created, updated, moved, archived, newLists, before, changes }
}
