import { beforeEach, expect, test } from 'vitest'
import { clearAll, getImage, listLive } from './db'
import { attachImages, byOrder, coverOf, createBoard, createCard, createGroup, createList, deleteBoard, deleteGroup, deleteList, moveAllCards, moveBoard, moveCard, moveList, orderAt, removeImage, restoreCard, archiveCard, updateCard } from './records'

beforeEach(async () => {
  await clearAll()
})

const everything = async () => ({
  groups: await listLive('groups'),
  boards: await listLive('boards'),
  lists: (await listLive('lists')).sort(byOrder),
  cards: (await listLive('cards')).sort(byOrder),
})

test('orderAt places between neighbours, at the start or the end', () => {
  const items = [
    { id: 'a', order: 1 },
    { id: 'b', order: 2 },
  ]
  expect(orderAt(items, null, null)).toBe(3)
  expect(orderAt(items, null, 'a')).toBe(0)
  expect(orderAt(items, null, 'b')).toBe(1.5)
  expect(orderAt(items, 'a', null)).toBe(3)
  expect(orderAt([], null, null)).toBe(1)
})

test('a new board comes with three lists', async () => {
  const board = await createBoard({ name: ' Gamedev ' }, [])
  const { lists } = await everything()
  expect(board.name).toBe('Gamedev')
  expect(lists.map((l) => l.name)).toEqual(['Zu erledigen', 'In Arbeit', 'Erledigt'])
  expect(lists.every((l) => l.boardId === board.id)).toBe(true)
})

test('cards move within and between lists', async () => {
  const board = await createBoard({ name: 'B' }, [])
  let all = await everything()
  const [todo, doing] = all.lists
  const one = await createCard({ boardId: board.id, listId: todo.id, title: 'Eins' }, all.cards)
  all = await everything()
  const two = await createCard({ boardId: board.id, listId: todo.id, title: 'Zwei' }, all.cards)
  all = await everything()
  await moveCard(two, todo, one.id, all.cards)
  all = await everything()
  expect(all.cards.filter((c) => c.listId === todo.id).map((c) => c.title)).toEqual(['Zwei', 'Eins'])
  await moveCard(all.cards.find((c) => c.id === one.id)!, doing, null, all.cards)
  all = await everything()
  expect(all.cards.find((c) => c.id === one.id)!.listId).toBe(doing.id)
  const top = await createCard({ boardId: board.id, listId: todo.id, title: 'Oben' }, all.cards, { atTop: true })
  all = await everything()
  expect(all.cards.filter((c) => c.listId === todo.id)[0].id).toBe(top.id)
  expect(await moveAllCards(todo, doing, all.cards)).toBe(2)
  all = await everything()
  expect(all.cards.filter((c) => c.listId === doing.id).map((c) => c.title)).toEqual(['Eins', 'Oben', 'Zwei'])
})

test('lists reorder; deleting a list takes its cards', async () => {
  const board = await createBoard({ name: 'B' }, [])
  let all = await everything()
  await moveList(all.lists[2], all.lists[0].id, all.lists)
  all = await everything()
  expect(all.lists.map((l) => l.name)).toEqual(['Erledigt', 'Zu erledigen', 'In Arbeit'])
  const extra = await createList(board.id, 'Ideen', all.lists)
  all = await everything()
  await createCard({ boardId: board.id, listId: extra.id, title: 'X' }, all.cards)
  await deleteList(extra, (await everything()).cards)
  all = await everything()
  expect(all.lists).toHaveLength(3)
  expect(all.cards).toHaveLength(0)
})

test('a deadline without date loses its time and its tick', async () => {
  const board = await createBoard({ name: 'B' }, [])
  const all = await everything()
  const card = await createCard({ boardId: board.id, listId: all.lists[0].id, title: 'D', due: '2026-12-24', time: '10:00', done: true, priority: 1 }, all.cards)
  await updateCard(card, { due: undefined })
  const saved = (await everything()).cards[0]
  expect(saved.due).toBeUndefined()
  expect(saved.time).toBeUndefined()
  expect(saved.done).toBeUndefined()
  expect(saved.priority).toBe(1)
})

test('archived cards come back to their list', async () => {
  const board = await createBoard({ name: 'B' }, [])
  let all = await everything()
  const card = await createCard({ boardId: board.id, listId: all.lists[1].id, title: 'A' }, all.cards)
  await archiveCard(card)
  all = await everything()
  expect(all.cards[0].archived).toBe(true)
  await restoreCard(all.cards[0], all.lists, all.cards)
  all = await everything()
  expect(all.cards[0].archived).toBeUndefined()
  expect(all.cards[0].listId).toBe(all.lists[1].id)
})

test('pictures: attach, cover, remove', async () => {
  const board = await createBoard({ name: 'B' }, [])
  const all = await everything()
  const card = await createCard({ boardId: board.id, listId: all.lists[0].id, title: 'P' }, all.cards)
  const data = new Uint8Array([1, 2, 3])
  await attachImages(card, [
    { name: 'a', type: 'image/webp', width: 1, height: 1, data },
    { name: 'b', type: 'image/webp', width: 1, height: 1, data },
  ])
  let saved = (await everything()).cards[0]
  expect(saved.images!.map((i) => i.name)).toEqual(['a', 'b'])
  expect(coverOf(saved)!.name).toBe('a')
  await updateCard(saved, { cover: saved.images![1].id })
  saved = (await everything()).cards[0]
  expect(coverOf(saved)!.name).toBe('b')
  const second = saved.images![1].id
  await removeImage(saved, second)
  saved = (await everything()).cards[0]
  expect(saved.cover).toBeUndefined()
  expect(await getImage(second)).toBeUndefined()
  expect(coverOf({ ...saved, cover: 'none' })).toBeUndefined()
})

test('groups: boards move in and stay when the group goes; deleting a board takes everything', async () => {
  const group = await createGroup('Arbeit', [])
  let board = await createBoard({ name: 'B' }, [])
  await moveBoard(board, group.id, null, (await everything()).boards)
  board = (await everything()).boards[0]
  expect(board.groupId).toBe(group.id)
  await deleteGroup(group, (await everything()).boards)
  let all = await everything()
  expect(all.groups).toHaveLength(0)
  expect(all.boards[0].groupId).toBeUndefined()
  await createCard({ boardId: board.id, listId: all.lists[0].id, title: 'C' }, all.cards)
  await deleteBoard(all.boards[0], await everything())
  all = await everything()
  expect([all.boards.length, all.lists.length, all.cards.length]).toEqual([0, 0, 0])
})
