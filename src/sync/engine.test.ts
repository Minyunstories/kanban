import { beforeEach, expect, test } from 'vitest'
import { clearAll, getRecord, listLive, readEverything } from '../storage/db'
import { attachImages, createCard, deleteCard, updateCard } from '../storage/records'
import { getImage, imageIds } from '../storage/db'
import { clearUnusedImages, runSync } from './engine'
import { createFakeGitHub } from './fakeGitHub'
import { MARKER_PATH, recordsToFiles, type AllRecords } from './files'

/**
 * Two devices share one fake-indexeddb. A device is simulated by swapping its whole database
 * content in and out around each step.
 */
const devices = new Map<string, { records: AllRecords; base: unknown }>()
let current: string | null = null

async function on(name: string) {
  if (current) devices.set(current, { records: await readEverything(), base: await baseOf() })
  await clearAll()
  const saved = devices.get(name)
  if (saved) {
    const { mergeIncoming, db } = await import('../storage/db')
    await mergeIncoming(saved.records)
    if (saved.base) await (await db()).put('syncState', saved.base as never)
  }
  current = name
}
async function baseOf() {
  const { db } = await import('../storage/db')
  return (await (await db()).getAll('syncState'))[0]
}

beforeEach(async () => {
  devices.clear()
  current = null
  await clearAll()
})


const titles = async () => (await listLive('cards')).map((t) => t.title).sort()
const createTask = ({ title }: { title: string }) => createCard({ title, boardId: 'b', listId: 'l' }, [])
const updateTask = updateCard

test('an empty repository is set up and receives everything', async () => {
  const repo = createFakeGitHub()
  await on('A')
  await createTask({ title: 'Müll raus' })
  const result = await runSync(repo)
  expect(result.pushed).toBeGreaterThan(0)
  const files = [...(await repo.files()).keys()]
  expect(files).toHaveLength(1)
  expect(files[0]).toMatch(/^kanban\/karten\/\d{4}-\d{2}\.json$/)
  expect((await repo.getTree((await repo.getHead())!.tree)).has(MARKER_PATH)).toBe(true)
  const commits = repo.commits
  await runSync(repo)
  expect(repo.commits).toBe(commits)
})

test('another device receives the tasks, and changes on both sides survive', async () => {
  const repo = createFakeGitHub()
  await on('A')
  await createTask({ title: 'Eins' })
  await runSync(repo)
  await on('B')
  await runSync(repo)
  expect(await titles()).toEqual(['Eins'])
  await createTask({ title: 'Von B' })
  await on('A')
  await createTask({ title: 'Von A' })
  await runSync(repo)
  await on('B')
  await runSync(repo)
  await on('A')
  await runSync(repo)
  for (const device of ['A', 'B']) {
    await on(device)
    expect(await titles()).toEqual(['Eins', 'Von A', 'Von B'])
  }
  expect(recordsToFiles(devices.get('A')!.records)).toEqual(await repo.files())
})

test('the same task changed on both devices: the later change wins everywhere', async () => {
  const repo = createFakeGitHub()
  await on('A')
  const task = await createTask({ title: 'Alt' })
  await runSync(repo)
  await on('B')
  await runSync(repo)
  await updateTask((await getRecord('cards', task.id))!, { title: 'Von B (früher)' })
  await on('A')
  await new Promise((resolve) => setTimeout(resolve, 5))
  await updateTask((await getRecord('cards', task.id))!, { title: 'Von A (später)' })
  await on('B')
  await runSync(repo)
  await on('A')
  await runSync(repo)
  await on('B')
  await runSync(repo)
  for (const device of ['A', 'B']) {
    await on(device)
    expect((await getRecord('cards', task.id))!.title).toBe('Von A (später)')
  }
})

test('a change made while the run is fetching is kept and sent next time', async () => {
  const repo = createFakeGitHub()
  await on('A')
  await createTask({ title: 'Start' })
  await runSync(repo)
  await on('B')
  await runSync(repo)
  await createTask({ title: 'Von B' })
  await runSync(repo)
  await on('A')
  const original = repo.getBlob.bind(repo)
  let typed = false
  repo.getBlob = async (sha) => {
    if (!typed) {
      typed = true
      await createTask({ title: 'Während des Laufs' })
    }
    return original(sha)
  }
  await runSync(repo)
  repo.getBlob = original
  await runSync(repo)
  expect(await titles()).toEqual(['Start', 'Von B', 'Während des Laufs'])
  expect([...(await repo.files()).values()].join('')).toContain('Während des Laufs')
})

test('another device pushing in between makes the run look again', async () => {
  const repo = createFakeGitHub()
  await on('A')
  await createTask({ title: 'Eins' })
  await runSync(repo)
  const realCommit = repo.commit.bind(repo)
  let first = true
  repo.commit = async (input) => {
    if (first) {
      first = false
      const head = (await repo.getHead())!
      await realCommit({ parent: head.commit, baseTree: head.tree, write: new Map(), inline: new Map([['notes.txt', 'x']]), remove: [], message: 'other' })
    }
    return realCommit(input)
  }
  await createTask({ title: 'Zwei' })
  await runSync(repo)
  expect([...(await repo.files()).values()].join('')).toContain('Zwei')
})

test('unreadable files in the repository are left alone', async () => {
  const repo = createFakeGitHub()
  await on('A')
  await createTask({ title: 'Eins' })
  await runSync(repo)
  const head = (await repo.getHead())!
  await repo.commit({ parent: head.commit, baseTree: head.tree, write: new Map(), inline: new Map([['kanban/boards.json', 'kaputt']]), remove: [], message: 'hand' })
  await runSync(repo)
  expect((await repo.files()).get('kanban/boards.json')).toBe('kaputt')
})

test('pictures travel with their card and leave with it', async () => {
  const repo = createFakeGitHub()
  await on('A')
  const card = await createTask({ title: 'Mit Bild' })
  await attachImages(card, [{ name: 'shot.png', type: 'image/png', width: 2, height: 1, data: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) }])
  await runSync(repo)
  const id = (await getRecord('cards', card.id))!.images![0].id
  expect([...(await repo.files()).keys()]).toContain(`kanban/bilder/${id}.png`)
  await on('B')
  await runSync(repo)
  expect([...(await getImage(id))!.data]).toEqual([137, 80, 78, 71, 1, 2, 3])
  await deleteCard((await getRecord('cards', card.id))!)
  expect(await imageIds()).toEqual([id]) // kept a while for „Rückgängig“
  expect(await clearUnusedImages(await readEverything(), undefined, Date.now() + 2 * 3600_000)).toBe(1)
  expect(await imageIds()).toEqual([])
  await runSync(repo)
  expect([...(await repo.files()).keys()].some((path) => path.includes('bilder'))).toBe(false)
  await on('A')
  await runSync(repo)
  expect(await titles()).toEqual([])
})
