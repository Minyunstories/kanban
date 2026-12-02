import { expect, test } from 'vitest'
import type { Card } from '../model/types'
import { filesToRecords, imageIdOf, imagePath, recordsToFiles } from './files'

const card = (id: string, extra: Partial<Card> = {}): Card => ({ id, title: id, boardId: 'b', listId: 'l', createdAt: '2026-12-02T10:00:00.000Z', order: 1, updatedAt: '2026-12-02T10:00:00.000Z', ...extra })
const none = { groups: [], boards: [], lists: [] }

test('cards are stored by the month they were made in and read back the same', () => {
  const all = { ...none, cards: [card('b'), card('a', { createdAt: '2027-01-05T08:00:00.000Z', due: '2027-01-09', images: [{ id: 'x', name: 'x', type: 'image/webp', width: 1, height: 1 }] })] }
  const files = recordsToFiles(all)
  expect([...files.keys()].sort()).toEqual(['kanban/karten/2026-12.json', 'kanban/karten/2027-01.json'])
  const back = filesToRecords(files)
  expect(back.cards.map((t) => t.id).sort()).toEqual(['a', 'b'])
  expect(recordsToFiles({ ...back, ...none })).toEqual(files)
})

test('broken records are skipped, tombstones are kept', () => {
  const text = JSON.stringify([
    card('ok'),
    { id: 'gone', createdAt: '2026-12-02T10:00:00.000Z', updatedAt: 'x', deleted: true },
    { ...card('bad'), due: 'morgen' },
    { ...card('bad2'), listId: undefined },
  ])
  const read = filesToRecords(new Map([['kanban/karten/2026-12.json', text], ['kanban/boards.json', '{']]))
  expect(read.cards.map((t) => t.id)).toEqual(['ok', 'gone'])
  expect(read.unreadable).toEqual(['kanban/boards.json'])
})

test('picture paths', () => {
  expect(imagePath('abc-1', 'image/webp')).toBe('kanban/bilder/abc-1.webp')
  expect(imageIdOf('kanban/bilder/abc-1.webp')).toBe('abc-1')
  expect(imageIdOf('kanban/boards.json')).toBeNull()
})
