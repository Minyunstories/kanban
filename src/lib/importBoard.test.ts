import { beforeEach, expect, test } from 'vitest'
import { clearAll, listLive, putMany, readEverything } from '../storage/db'
import { byOrder, createCard } from '../storage/records'
import { applyImport, ImportError, parseImport, slug } from './importBoard'

beforeEach(async () => {
  await clearAll()
})

const sample = (lists: unknown[], project: Record<string, unknown> = {}) =>
  JSON.stringify({ kanban: 1, project: { key: 'github:me/game', name: 'MyGame', group: 'Gamedev', ...project }, labels: [{ name: 'Gameplay', color: '#5aa9ff' }], lists })

const state = async () => ({
  groups: await listLive('groups'),
  boards: await listLive('boards'),
  lists: (await listLive('lists')).sort(byOrder),
  cards: (await listLive('cards')).sort(byOrder),
})

test('reads plain JSON, a fenced block and text around it', () => {
  const json = sample([{ name: 'Zu erledigen', cards: ['Sprung'] }])
  expect(parseImport(json).name).toBe('MyGame')
  expect(parseImport('Hier ist der Export:\n```json\n' + json + '\n```\nViel Spaß').lists[0].cards[0].title).toBe('Sprung')
  expect(parseImport('Export: ' + json + ' – fertig').key).toBe('github:me/game')
})

test('fills in keys, priorities, checklists and labels', () => {
  const plan = parseImport(
    sample([
      {
        name: 'In Arbeit',
        cards: [
          { title: 'Über Wände springen', priority: 'hoch', due: '2026-12-24', labels: ['Gameplay', 'Audio'], checklist: [{ text: 'Animation', done: true }, 'Sound', ''] },
          { title: 'Über Wände springen', priority: 7, due: 'morgen' },
        ],
      },
      { name: 'in arbeit', cards: [{ key: 'x', title: 'Noch eine' }] },
      { cards: [{ title: 'ohne Liste' }] },
    ]),
  )
  expect(plan.lists).toHaveLength(1)
  const [a, b, c] = plan.lists[0].cards
  expect(a).toMatchObject({ key: 'uber-wande-springen', priority: 1, due: '2026-12-24', checklist: [{ text: 'Animation', done: true }, { text: 'Sound', done: false }] })
  expect(b.key).toBe('uber-wande-springen-2')
  expect(b.priority).toBeUndefined()
  expect(b.due).toBeUndefined()
  expect(c.key).toBe('x')
  expect(plan.labels.map((l) => l.name)).toEqual(['Gameplay', 'Audio'])
  expect(slug('Straße & Co.')).toBe('strasse-co')
})

test('says in German what is wrong', () => {
  expect(() => parseImport('kein json')).toThrow(ImportError)
  expect(() => parseImport('{"project":{"name":"x"}}')).toThrow(/Listen/)
  expect(() => parseImport('{"lists":[{"name":"a"}]}')).toThrow(/Name des Projekts/)
  expect(() => parseImport('{"project":{"name":"x"},"lists":[{"cards":[]}]}')).toThrow(/keine Liste/)
})

test('a first import makes a board in its group with lists, labels and cards', async () => {
  const plan = parseImport(
    sample([
      { name: 'Zu erledigen', cards: [{ title: 'Menü', labels: ['Gameplay'] }] },
      { name: 'Erledigt', cards: [{ title: 'Sprung', checklist: ['Animation'] }] },
    ]),
  )
  const result = await applyImport(plan, await readEverything())
  const { groups, boards, lists, cards } = await state()
  expect(groups.map((g) => g.name)).toEqual(['Gamedev'])
  expect(boards).toHaveLength(1)
  expect(boards[0]).toMatchObject({ name: 'MyGame', groupId: groups[0].id, importKey: 'github:me/game' })
  expect(lists.map((l) => l.name)).toEqual(['Zu erledigen', 'Erledigt'])
  expect(cards.map((c) => c.title).sort()).toEqual(['Menü', 'Sprung'])
  expect(cards.find((c) => c.title === 'Menü')!.labels).toEqual([boards[0].labels![0].id])
  expect(result).toMatchObject({ created: 2, updated: 0, moved: 0, archived: 0, newLists: 2 })

  // Undo takes it all away again.
  await putMany(result.before)
  const after = await state()
  expect(after.boards).toHaveLength(0)
  expect(after.lists).toHaveLength(0)
  expect(after.cards).toHaveLength(0)
  expect(after.groups).toHaveLength(0)
})

test('a later import updates, moves and archives, and leaves hand-made cards alone', async () => {
  const first = await applyImport(
    parseImport(sample([{ name: 'Zu erledigen', cards: [{ title: 'Menü', checklist: ['Knöpfe'] }, 'Sprung', 'Gegner'] }, { name: 'Erledigt', cards: [] }])),
    await readEverything(),
  )
  const board = first.board
  let { lists, cards } = await state()
  const todo = lists.find((l) => l.name === 'Zu erledigen')!
  const mine = await createCard({ boardId: board.id, listId: todo.id, title: 'Meine Idee' }, cards)
  const menu = cards.find((c) => c.title === 'Menü')!

  const second = await applyImport(
    parseImport(
      sample([
        { name: 'Zu erledigen', cards: [{ key: 'menu', title: 'Hauptmenü', priority: 2, checklist: [{ text: 'Knöpfe', done: true }, 'Töne'] }] },
        { name: 'In Arbeit', cards: ['Sprung'] },
        { name: 'Erledigt', cards: [] },
      ]),
    ),
    await readEverything(),
    (await listLive('boards'))[0],
  )
  ;({ lists, cards } = await state())
  expect(lists.map((l) => l.name)).toEqual(['Zu erledigen', 'Erledigt', 'In Arbeit'])
  const updatedMenu = cards.find((c) => c.id === menu.id)!
  expect(updatedMenu).toMatchObject({ title: 'Hauptmenü', priority: 2 })
  expect(updatedMenu.checklist![0]).toMatchObject({ id: menu.checklist![0].id, done: true })
  expect(cards.find((c) => c.title === 'Sprung')!.listId).toBe(lists.find((l) => l.name === 'In Arbeit')!.id)
  expect(cards.find((c) => c.title === 'Gegner')!.archived).toBe(true)
  expect(cards.find((c) => c.id === mine.id)).toMatchObject({ title: 'Meine Idee', listId: todo.id })
  expect(cards.find((c) => c.id === mine.id)!.archived).toBeUndefined()
  expect(second).toMatchObject({ created: 0, updated: 2, moved: 1, archived: 1, newLists: 1 })
  expect((await listLive('boards'))).toHaveLength(1)

  // The same export once more changes nothing.
  const third = await applyImport(
    parseImport(
      sample([
        { name: 'Zu erledigen', cards: [{ key: 'menu', title: 'Hauptmenü', priority: 2, checklist: [{ text: 'Knöpfe', done: true }, 'Töne'] }] },
        { name: 'In Arbeit', cards: ['Sprung'] },
        { name: 'Erledigt', cards: [] },
      ]),
    ),
    await readEverything(),
    (await listLive('boards'))[0],
  )
  expect(third).toMatchObject({ created: 0, updated: 0, moved: 0, archived: 0, newLists: 0 })
})
