import { BOARD_COLORS, type Attachment, type Board, type Card, type Group, type List, type PatternId } from '../model/types'
import type { AllRecords } from '../sync/files'
import { deleteImages, getRecord, putImage, putMany, putRecords } from './db'

export function newId(): string {
  return crypto.randomUUID()
}

const now = () => new Date().toISOString()

/** Leaves out empty values, so a record carries only what it has. */
function clean<T extends object>(record: T): T {
  const result = { ...record } as Record<string, unknown>
  for (const [key, value] of Object.entries(result)) if (value === undefined || value === '' || value === null) delete result[key]
  return result as T
}

/** Applies a patch; undefined or '' in the patch removes that value. */
function patched<T extends object>(record: T, patch: Partial<T>): T {
  const next = { ...record, ...patch } as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) if (value === undefined || value === '') delete next[key]
  return next as T
}

interface Ordered {
  id: string
  order: number
}

export function byOrder<T extends Ordered & { name?: string }>(a: T, b: T): number {
  return a.order - b.order || (a.name ?? '').localeCompare(b.name ?? '', 'de') || (a.id < b.id ? -1 : 1)
}

/**
 * The order value for an item placed before `beforeId` among `siblings` (or at the end).
 * Only the moved item changes, so two devices moving different items never clash.
 */
export function orderAt(siblings: Ordered[], movedId: string | null, beforeId: string | null): number {
  const others = siblings.filter((s) => s.id !== movedId).sort((a, b) => a.order - b.order)
  const index = beforeId ? others.findIndex((s) => s.id === beforeId) : others.length
  const at = index < 0 ? others.length : index
  const before = others[at - 1]?.order
  const after = others[at]?.order
  if (before === undefined && after === undefined) return 1
  if (before === undefined) return after! - 1
  if (after === undefined) return before + 1
  return (before + after) / 2
}

const endOf = (siblings: Ordered[]) => orderAt(siblings, null, null)

/* Groups */

export async function createGroup(name: string, groups: Group[]): Promise<Group> {
  const group: Group = { id: newId(), name: name.trim(), order: endOf(groups), updatedAt: '' }
  await putRecords('groups', [group])
  return group
}

export async function renameGroup(group: Group, name: string): Promise<void> {
  await putRecords('groups', [{ ...group, name: name.trim() }])
}

/** The heading goes; its boards stay, without group. */
export async function deleteGroup(group: Group, boards: Board[]): Promise<void> {
  const moved = boards.filter((b) => b.groupId === group.id).map((b) => patched(b, { groupId: undefined }))
  await putMany({ groups: [{ ...group, deleted: true }], boards: moved })
}

export async function moveGroup(group: Group, beforeId: string | null, groups: Group[]): Promise<void> {
  await putRecords('groups', [{ ...group, order: orderAt(groups, group.id, beforeId) }])
}

/* Boards */

export const STARTER_LISTS = ['Zu erledigen', 'In Arbeit', 'Erledigt']

export async function createBoard(
  draft: { name: string; color?: string; pattern?: PatternId; groupId?: string; lists?: string[] },
  boards: Board[],
): Promise<Board> {
  const siblings = boards.filter((b) => (b.groupId ?? '') === (draft.groupId ?? ''))
  const board: Board = clean({
    id: newId(),
    createdAt: now(),
    name: draft.name.trim(),
    groupId: draft.groupId,
    order: endOf(siblings),
    color: draft.color ?? BOARD_COLORS[boards.length % BOARD_COLORS.length],
    pattern: draft.pattern && draft.pattern !== 'none' ? draft.pattern : undefined,
    updatedAt: '',
  })
  const lists: List[] = (draft.lists ?? STARTER_LISTS).map((name, index) => ({ id: newId(), boardId: board.id, name, order: index + 1, updatedAt: '' }))
  await putMany({ boards: [board], lists })
  return board
}

export async function updateBoard(board: Board, patch: Partial<Board>): Promise<void> {
  const next = patched(board, patch)
  if (next.pattern === 'none') delete next.pattern
  await putRecords('boards', [next])
}

/** Puts a board into a group (or none), before `beforeId` among that group's boards. */
export async function moveBoard(board: Board, groupId: string | undefined, beforeId: string | null, boards: Board[]): Promise<void> {
  const siblings = boards.filter((b) => (b.groupId ?? '') === (groupId ?? ''))
  await putRecords('boards', [patched(board, { groupId, order: orderAt(siblings, board.id, beforeId) })])
}

function cardTombstone(card: Card): Card {
  return { id: card.id, createdAt: card.createdAt, deleted: true, updatedAt: card.updatedAt } as Card
}

/** The board with all its lists and cards. Their pictures go with the next sync. */
export async function deleteBoard(board: Board, all: Pick<AllRecords, 'lists' | 'cards'>): Promise<void> {
  const cards = all.cards.filter((c) => c.boardId === board.id && !c.deleted)
  await putMany({
    boards: [{ ...board, deleted: true }],
    lists: all.lists.filter((l) => l.boardId === board.id && !l.deleted).map((l) => ({ ...l, deleted: true as const })),
    cards: cards.map(cardTombstone),
  })
  await forgetImages(cards)
}

/* Lists */

export async function createList(boardId: string, name: string, lists: List[]): Promise<List> {
  const list: List = { id: newId(), boardId, name: name.trim(), order: endOf(lists.filter((l) => l.boardId === boardId)), updatedAt: '' }
  await putRecords('lists', [list])
  return list
}

export async function renameList(list: List, name: string): Promise<void> {
  await putRecords('lists', [{ ...list, name: name.trim() }])
}

export async function moveList(list: List, beforeId: string | null, lists: List[]): Promise<void> {
  await putRecords('lists', [{ ...list, order: orderAt(lists.filter((l) => l.boardId === list.boardId), list.id, beforeId) }])
}

/** The list and every card in it, archived ones included. */
export async function deleteList(list: List, cards: Card[]): Promise<void> {
  const gone = cards.filter((c) => c.listId === list.id && !c.deleted)
  await putMany({ lists: [{ ...list, deleted: true }], cards: gone.map(cardTombstone) })
  await forgetImages(gone)
}

/** Moves every open card of one list to the end of another (e.g. „Alle Karten verschieben“). */
export async function moveAllCards(from: List, to: List, cards: Card[]): Promise<number> {
  const target = cards.filter((c) => c.listId === to.id && !c.archived)
  const moving = cards.filter((c) => c.listId === from.id && !c.archived).sort(byOrder)
  let order = endOf(target)
  const moved = moving.map((c) => ({ ...c, listId: to.id, boardId: to.boardId, order: order++ }))
  await putMany({ cards: moved })
  return moved.length
}

/* Cards */

export type CardDraft = Partial<Omit<Card, 'id' | 'createdAt' | 'updatedAt'>> & { boardId: string; listId: string; title: string }

export async function createCard(draft: CardDraft, cards: Card[], options: { atTop?: boolean } = {}): Promise<Card> {
  const siblings = cards.filter((c) => c.listId === draft.listId && !c.archived)
  const order = options.atTop ? orderAt(siblings, null, [...siblings].sort(byOrder)[0]?.id ?? null) : endOf(siblings)
  const card: Card = clean({ ...draft, title: draft.title.trim(), id: newId(), createdAt: now(), order, updatedAt: '' })
  await putRecords('cards', [card])
  return (await getRecord('cards', card.id))!
}

export async function updateCard(card: Card, patch: Partial<Card>): Promise<void> {
  const next = patched(card, patch)
  if (!next.due) {
    delete next.time
    delete next.done
  }
  await putRecords('cards', [next])
}

/** Puts a card into a list (of any board), before `beforeId` among that list's cards (or at the end). */
export async function moveCard(card: Card, list: List, beforeId: string | null, cards: Card[]): Promise<void> {
  const siblings = cards.filter((c) => c.listId === list.id && !c.archived)
  await putRecords('cards', [{ ...card, listId: list.id, boardId: list.boardId, order: orderAt(siblings, card.id, beforeId) }])
}

export async function archiveCard(card: Card): Promise<void> {
  await putRecords('cards', [{ ...card, archived: true }])
}

/** Back onto the board, at the end of its list (or the board's first list, if that one is gone). */
export async function restoreCard(card: Card, lists: List[], cards: Card[]): Promise<void> {
  const boardLists = lists.filter((l) => l.boardId === card.boardId).sort(byOrder)
  const list = boardLists.find((l) => l.id === card.listId) ?? boardLists[0]
  if (!list) return
  const next = { ...card, listId: list.id, order: endOf(cards.filter((c) => c.listId === list.id && !c.archived)) }
  delete next.archived
  await putRecords('cards', [next])
}

export async function deleteCard(card: Card): Promise<void> {
  await putRecords('cards', [cardTombstone(card)])
  await forgetImages([card])
}

/** Pictures of deleted cards leave this device at once; the repository loses them with the next sync. */
async function forgetImages(cards: Card[]): Promise<void> {
  await deleteImages(cards.flatMap((c) => (c.images ?? []).map((i) => i.id)))
}

/** A prepared picture (see lib/images.ts), stored and attached to the card. */
export async function attachImages(card: Card, images: (Omit<Attachment, 'id'> & { data: Uint8Array })[]): Promise<void> {
  if (images.length === 0) return
  const added: Attachment[] = []
  for (const { data, ...meta } of images) {
    const id = newId()
    await putImage({ id, type: meta.type, data, addedAt: Date.now() })
    added.push({ id, ...meta })
  }
  const fresh = (await getRecord('cards', card.id)) ?? card
  await updateCard(fresh, { images: [...(fresh.images ?? []), ...added] })
}

export async function removeImage(card: Card, imageId: string): Promise<void> {
  const images = (card.images ?? []).filter((i) => i.id !== imageId)
  await updateCard(card, { images: images.length ? images : undefined, cover: card.cover === imageId ? undefined : card.cover })
  await deleteImages([imageId])
}

/** The picture on the card front, if any. */
export function coverOf(card: Card): Attachment | undefined {
  if (card.cover === 'none' || !card.images?.length) return undefined
  return card.images.find((i) => i.id === card.cover) ?? card.images[0]
}
