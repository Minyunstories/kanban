import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Board, Card, List } from '../model/types'
import { createFakeGitHub } from '../sync/fakeGitHub'
import { filesToRecords, MARKER_PATH, recordsToFiles, type AllRecords } from '../sync/files'
import type { RemoteApi } from '../sync/github'
import { apiFromEnv, findRepository, findToken, projectKey, runCli } from './cli'
import { vi } from 'vitest'

const T = '2026-12-01T10:00:00.000Z'

function seed(): AllRecords {
  const board: Board = { id: 'b1', createdAt: T, name: 'MyGame', order: 1, color: '#2f6fb3', importKey: 'github:Minyunstories/MyGame', updatedAt: T }
  const other: Board = { id: 'b2', createdAt: T, name: 'Haushalt', order: 2, color: '#1f8a70', updatedAt: T }
  const lists: List[] = [
    { id: 'l1', boardId: 'b1', name: 'Zu erledigen', order: 1, updatedAt: T },
    { id: 'l2', boardId: 'b1', name: 'In Arbeit', order: 2, updatedAt: T },
    { id: 'l3', boardId: 'b1', name: 'Erledigt', order: 3, updatedAt: T },
    { id: 'l4', boardId: 'b2', name: 'Offen', order: 1, updatedAt: T },
  ]
  const cards: Card[] = [
    { id: 'c1', createdAt: T, boardId: 'b1', listId: 'l1', title: 'Doppelsprung', order: 1, updatedAt: T },
    { id: 'c2', createdAt: T, boardId: 'b1', listId: 'l1', title: 'Bug: Spieler fällt durch Boden', order: 2, checklist: [{ id: 'i1', text: 'Reproduzieren' }], updatedAt: T },
    { id: 'c3', createdAt: T, boardId: 'b2', listId: 'l4', title: 'Fenster putzen', order: 1, updatedAt: T },
  ]
  return { groups: [], boards: [board, other], lists, cards }
}

async function setup() {
  const api = createFakeGitHub()
  const files = recordsToFiles(seed())
  files.set(MARKER_PATH, '{"app":"kanban"}\n')
  await api.commit({ parent: null, baseTree: null, write: new Map(), inline: files, remove: [], message: 'start' })
  const run = (...argv: string[]) => runCli(argv, { api, cwd: tmpdir(), readInput: () => '' })
  const records = async () => filesToRecords(await api.files())
  return { api, run, records }
}

describe('Claude API', () => {
  it('lists boards and shows one by its project key', async () => {
    const { run } = await setup()
    expect(await run('boards')).toEqual([
      { id: 'b1', name: 'MyGame', key: 'github:Minyunstories/MyGame', openCards: 2 },
      { id: 'b2', name: 'Haushalt', openCards: 1 },
    ])
    const board = (await run('board', '--board', 'github:minyunstories/mygame')) as { lists: { name: string; cards: { title: string }[] }[] }
    expect(board.lists.map((l) => [l.name, l.cards.map((c) => c.title)])).toEqual([
      ['Zu erledigen', ['Doppelsprung', 'Bug: Spieler fällt durch Boden']],
      ['In Arbeit', []],
      ['Erledigt', []],
    ])
  })

  it('adds a card with labels (made on the board) and writes files the app reads back', async () => {
    const { api, run, records } = await setup()
    const out = (await run('add', '--board', 'MyGame', '--list', 'In Arbeit', '--title', 'Bug: Kamera ruckelt', '--priority', 'hoch', '--label', 'Bug', '--key', 'bug-kamera', '--check', 'Ursache finden')) as { result: { added: { labels: string[] } } }
    expect(out.result.added.labels).toEqual(['Bug'])
    expect(api.commits).toBe(2)
    const data = await records()
    const card = data.cards.find((c) => c.title === 'Bug: Kamera ruckelt')!
    expect(card).toMatchObject({ listId: 'l2', priority: 1, importKey: 'bug-kamera', order: 1 })
    expect(card.updatedAt > T).toBe(true)
    const board = data.boards.find((b) => b.id === 'b1')!
    expect(board.labels).toEqual([{ id: card.labels![0], name: 'Bug', color: expect.any(String) }])
    expect(board.updatedAt > T).toBe(true)
    // Untouched records keep their time, so the app's merge leaves its own changes alone.
    expect(data.cards.find((c) => c.id === 'c1')!.updatedAt).toBe(T)
    // The files are written exactly as the app writes them.
    expect(await api.files()).toEqual(new Map([...recordsToFiles(data)]))
  })

  it('updates a card: progress, checklist, moving and finishing', async () => {
    const { run, records } = await setup()
    await run('update', '--card', 'fällt durch', '--board', 'b1', '--append', 'Ursache: Collider zu dünn.', '--tick', 'Reproduzieren', '--check', 'Fix testen', '--list', 'in arbeit')
    let card = (await records()).cards.find((c) => c.id === 'c2')!
    expect(card).toMatchObject({ listId: 'l2', text: 'Ursache: Collider zu dünn.', checklist: [{ id: 'i1', text: 'Reproduzieren', done: true }, { text: 'Fix testen' }] })
    await run('done', '--board', 'b1', '--card', 'c2', '--tick', 'Fix testen')
    card = (await records()).cards.find((c) => c.id === 'c2')!
    expect(card.listId).toBe('l3')
    expect(card.checklist!.every((i) => i.done)).toBe(true)
    await run('update', '--board', 'b1', '--card', 'c2', '--archive')
    expect((await records()).cards.find((c) => c.id === 'c2')!.archived).toBe(true)
  })

  it('does not commit when nothing changes, nor on a dry run', async () => {
    const { api, run } = await setup()
    await run('update', '--board', 'b1', '--card', 'Doppelsprung', '--title', 'Doppelsprung')
    await run('add', '--board', 'b1', '--title', 'Probe', '--dry-run')
    expect(api.commits).toBe(1)
  })

  it('starts over when the app pushed in between', async () => {
    const { api, records } = await setup()
    let interfered = false
    const racing: RemoteApi = {
      ...api,
      id: api.id,
      async commit(input) {
        if (!interfered) {
          interfered = true
          // Another device moves a card right before Claude's commit.
          const data = filesToRecords(await api.files())
          const moved = data.cards.map((c) => (c.id === 'c1' ? { ...c, listId: 'l2', updatedAt: '2026-12-05T00:00:00.000Z' } : c))
          const head = (await api.getHead())!
          await api.commit({ parent: head.commit, baseTree: head.tree, write: new Map(), inline: recordsToFiles({ ...data, cards: moved }), remove: [], message: 'app' })
        }
        return api.commit(input)
      },
    }
    await runCli(['add', '--board', 'b1', '--title', 'Neu'], { api: racing, cwd: tmpdir(), readInput: () => '' })
    const data = await records()
    expect(data.cards.find((c) => c.id === 'c1')!.listId).toBe('l2')
    expect(data.cards.some((c) => c.title === 'Neu')).toBe(true)
  })

  it('explains unclear or missing references', async () => {
    const { run } = await setup()
    await expect(run('update', '--board', 'b1', '--card', 'sp', '--title', 'x')).rejects.toThrow(/nicht eindeutig: Doppelsprung, Bug: Spieler/)
    await expect(run('add', '--board', 'Nope', '--title', 'x')).rejects.toThrow(/Board „Nope“ nicht gefunden. Vorhanden: MyGame/)
    await expect(run('move', '--board', 'b1', '--card', 'c1', '--list', 'Später')).rejects.toThrow(/Liste „Später“ nicht gefunden/)
    await expect(run('update', '--board', 'b1', '--card', 'c1', '--due', '24.12.')).rejects.toThrow(/JJJJ-MM-TT/)
  })

  it('imports a whole project state and updates it on the next import', async () => {
    const { api, records } = await setup()
    const importing = (value: unknown) => runCli(['import', 'stand.json'], { api, cwd: tmpdir(), readInput: () => JSON.stringify(value) })
    const first = { kanban: 1, project: { key: 'github:Minyunstories/Neu', name: 'Neu', group: 'Gamedev' }, lists: [{ name: 'Offen', cards: [{ key: 'a', title: 'A' }, 'B'] }] }
    expect(await importing(first)).toMatchObject({ result: { board: 'Neu', createdBoard: true, created: 2 } })
    const second = { ...first, lists: [{ name: 'Erledigt', cards: [{ key: 'a', title: 'A' }] }] }
    expect(await importing(second)).toMatchObject({ result: { updatedBoard: true, moved: 1, archived: 1 } })
    const data = await records()
    expect(data.groups.map((g) => g.name)).toEqual(['Gamedev'])
    expect(data.boards.filter((b) => b.name === 'Neu')).toHaveLength(1)
  })

  it('finds the board of the Git repository in the current folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'kanban-'))
    mkdirSync(join(root, '.git'))
    mkdirSync(join(root, 'Assets', 'Scripts'), { recursive: true })
    writeFileSync(join(root, '.git', 'config'), '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://github.com/Minyunstories/MyGame.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n')
    expect(projectKey(join(root, 'Assets', 'Scripts'))).toBe('github:Minyunstories/MyGame')
    writeFileSync(join(root, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:Someone/other-repo\n')
    expect(projectKey(root)).toBe('github:Someone/other-repo')
  })

  it('reads the token from the environment, else from a file', () => {
    const home = mkdtempSync(join(tmpdir(), 'kanban-home-'))
    expect(findToken({ HOME: home })).toBeUndefined()
    mkdirSync(join(home, '.config', 'kanban'), { recursive: true })
    writeFileSync(join(home, '.config', 'kanban', 'token'), '\n  github_pat_datei  \n')
    expect(findToken({ HOME: home })).toBe('github_pat_datei')
    expect(findToken({ HOME: home, KANBAN_TOKEN: 'github_pat_env' })).toBe('github_pat_env')
    const other = join(home, 'anderswo.txt')
    writeFileSync(other, 'github_pat_anders')
    expect(findToken({ HOME: home, KANBAN_TOKEN_FILE: other })).toBe('github_pat_anders')
    expect(() => findToken({ KANBAN_TOKEN_FILE: join(home, 'fehlt') })).toThrow(/gibt es nicht/)
  })

  it('reads the data repository from the environment, else from a file, and never guesses it', () => {
    const home = mkdtempSync(join(tmpdir(), 'kanban-repo-'))
    expect(() => findRepository({ HOME: home })).toThrow(/KANBAN_REPO/)
    mkdirSync(join(home, '.config', 'kanban'), { recursive: true })
    writeFileSync(join(home, '.config', 'kanban', 'repo'), '\n  jemand/datei  \n')
    expect(findRepository({ HOME: home })).toEqual({ owner: 'jemand', repo: 'datei' })
    expect(findRepository({ HOME: home, KANBAN_REPO: 'jemand/umgebung' })).toEqual({ owner: 'jemand', repo: 'umgebung' })
    expect(() => findRepository({ KANBAN_REPO: 'ohne-schraegstrich' })).toThrow(/owner\/repo/)
  })

  it('without a token sends no Authorization and stays under /repos/<owner>/<repo>/ (for a network secret)', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    const fake = vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
      calls.push({ url, headers: init.headers })
      return new Response(JSON.stringify(url.includes('/git/ref/') ? { object: { sha: 'c1' } } : { tree: { sha: 't1' } }), { status: 200 })
    })
    vi.stubGlobal('fetch', fake)
    try {
      const home = mkdtempSync(join(tmpdir(), 'kanban-empty-'))
      await apiFromEnv({ HOME: home, KANBAN_REPO: 'jemand/meine-boards' }).getHead()
      expect(calls.map((c) => c.url)).toEqual([
        'https://api.github.com/repos/jemand/meine-boards/git/ref/heads/main',
        'https://api.github.com/repos/jemand/meine-boards/git/commits/c1',
      ])
      expect(calls.every((c) => !('Authorization' in c.headers))).toBe(true)
      calls.length = 0
      await apiFromEnv({ HOME: home, KANBAN_REPO: 'jemand/meine-boards', KANBAN_TOKEN: 'github_pat_x', KANBAN_BRANCH: 'daten' }).getHead()
      expect(calls[0].url).toMatch(/\/git\/ref\/heads\/daten$/)
      expect(calls[0].headers.Authorization).toBe('Bearer github_pat_x')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
