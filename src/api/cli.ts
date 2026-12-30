import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createGitHubApi, GitHubError, type RemoteApi } from '../sync/github'
import { addCard, addList, ApiError, createBoard, describeBoard, describeBoards, describeOneCard, findBoard, findCard, importProject, updateCard, type CardInput } from './ops'
import { readSnapshot, runOperation } from './remote'

export const VERSION = 1

export const HELP = `Kanban-API für Claude (Version ${VERSION})

Aufruf: node kanban.mjs <befehl> [optionen]
Token:    KANBAN_TOKEN (Fine-grained Token, Contents: Read and write auf dem Daten-Repo),
          sonst die Datei ~/.config/kanban/token (anderer Ort: KANBAN_TOKEN_FILE),
          sonst ohne eigenen Header (ein Netzwerk-Secret der Cloud-Umgebung setzt ihn)
Daten:    KANBAN_REPO (owner/repo des Daten-Repos), sonst die Datei ~/.config/kanban/repo,
          KANBAN_BRANCH (Standard: main)

Lesen
  boards                                   alle Boards (id, name, group, key, offene Karten)
  board  [--board B] [--archived]          Listen und Karten eines Boards
  card   [--board B] --card C              eine Karte

Schreiben (jede Änderung ist ein Commit; --dry-run zeigt nur, was passieren würde)
  add    [--board B] --title T [--list L] [Kartenfelder]
  update [--board B] --card C [Kartenfelder] [--list L] [--archive | --restore]
  move   [--board B] --card C --list L [--top]
  done   [--board B] --card C              in die letzte Liste (z. B. „Erledigt“) schieben
  add-list [--board B] --name N [--limit 3]
  create-board --name N [--group G] [--key K] [--color #rrggbb] [--list L ...]
  import <datei.json | -> [--board B]      ganzer Projektstand im Import-Format der App

Kartenfelder
  --title T  --text T  --append T (Absatz unten anhängen)  --priority 1|2|3|hoch|mittel|niedrig|none
  --due JJJJ-MM-TT|none  --time HH:MM|none  --deadline-met / --deadline-open
  --labels a,b (ersetzen)  --label x (dazu, mehrfach)  --unlabel x
  --check "Punkt" (neu, mehrfach)  --tick "Punkt" (abhaken)  --untick "Punkt"
  --key K (fester Schlüssel, z. B. bug-123)  --top (oben in die Liste)

B: Board-Id, Schlüssel (z. B. github:Minyunstories/MyGame) oder Name. Ohne --board: das Board,
   dessen Schlüssel github:<owner>/<repo> des Git-Repos im aktuellen Ordner ist.
L: Listenname oder Id.   C: Karten-Id, Schlüssel, Titel oder eindeutiger Teil des Titels.
Ausgabe: JSON auf stdout. Fehler: JSON {"error": …} und Exit-Code 1.
`

type Flags = Map<string, string[]>

const BOOLEAN = new Set(['archived', 'dry-run', 'top', 'archive', 'restore', 'deadline-met', 'deadline-open', 'help'])

export function parseArgs(argv: string[]): { command: string; positional: string[]; flags: Flags } {
  const flags: Flags = new Map()
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2)
      let value: string
      if (eq > 0) value = arg.slice(eq + 1)
      else if (BOOLEAN.has(name)) value = 'true'
      else {
        if (i + 1 >= argv.length) throw new ApiError(`--${name} braucht einen Wert.`)
        value = argv[++i]
      }
      flags.set(name, [...(flags.get(name) ?? []), value])
    } else positional.push(arg)
  }
  return { command: positional.shift() ?? 'help', positional, flags }
}

const one = (flags: Flags, name: string) => flags.get(name)?.at(-1)
const many = (flags: Flags, name: string) => flags.get(name)
const commaList = (value: string | undefined) => value?.split(',').map((s) => s.trim()).filter(Boolean)

export function cardInput(flags: Flags): CardInput {
  const input: CardInput = {
    list: one(flags, 'list'),
    title: one(flags, 'title'),
    text: one(flags, 'text'),
    appendText: many(flags, 'append')?.join('\n\n'),
    priority: one(flags, 'priority'),
    due: one(flags, 'due'),
    time: one(flags, 'time'),
    done: flags.has('deadline-met') ? true : flags.has('deadline-open') ? false : undefined,
    labels: flags.has('labels') ? commaList(one(flags, 'labels')) ?? [] : undefined,
    addLabels: many(flags, 'label'),
    removeLabels: many(flags, 'unlabel'),
    check: many(flags, 'check'),
    tick: many(flags, 'tick'),
    untick: many(flags, 'untick'),
    key: one(flags, 'key'),
    top: flags.has('top') || undefined,
    archive: flags.has('archive') || undefined,
    restore: flags.has('restore') || undefined,
  }
  for (const key of Object.keys(input) as (keyof CardInput)[]) if (input[key] === undefined) delete input[key]
  return input
}

/** github:<owner>/<repo> of the Git repository around the folder, if it has a GitHub remote. */
export function projectKey(folder: string): string | undefined {
  let dir = resolve(folder)
  for (;;) {
    const config = join(dir, '.git', 'config')
    if (existsSync(config)) {
      const text = readFileSync(config, 'utf8')
      const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(text)?.[1] ?? /url\s*=\s*(\S*github\.com\S+)/.exec(text)?.[1]
      const match = url && /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url)
      return match ? `github:${match[1]}/${match[2]}` : undefined
    }
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

export interface CliContext {
  api: RemoteApi
  cwd: string
  readInput: (path: string) => string
}

function boardRef(flags: Flags, context: CliContext): string {
  const given = one(flags, 'board')
  if (given) return given
  const key = projectKey(context.cwd)
  if (!key) throw new ApiError('Kein --board angegeben, und der aktuelle Ordner ist kein Git-Repo mit GitHub-Remote.')
  return key
}

function need(flags: Flags, name: string): string {
  const value = one(flags, name)
  if (!value?.trim()) throw new ApiError(`--${name} fehlt.`)
  return value
}

export async function runCli(argv: string[], context: CliContext): Promise<unknown> {
  const { command, positional, flags } = parseArgs(argv)
  const dryRun = flags.has('dry-run')
  const write = (message: string, operation: Parameters<typeof runOperation>[1]) => runOperation(context.api, operation, { message: `Claude: ${message}`, dryRun })

  switch (command) {
    case 'boards':
      return describeBoards((await readSnapshot(context.api)).data)
    case 'board': {
      const { data } = await readSnapshot(context.api)
      return describeBoard(data, findBoard(data, boardRef(flags, context)), { archived: flags.has('archived') })
    }
    case 'card': {
      const { data } = await readSnapshot(context.api)
      const board = findBoard(data, boardRef(flags, context))
      return describeOneCard(data, board, findCard(data, board, need(flags, 'card')))
    }
    case 'add': {
      const ref = boardRef(flags, context)
      const title = need(flags, 'title')
      return write(`Karte „${title}“`, (data) => addCard(data, ref, { ...cardInput(flags), title }))
    }
    case 'update':
    case 'move': {
      const ref = boardRef(flags, context)
      const card = need(flags, 'card')
      if (command === 'move') need(flags, 'list')
      return write(`Karte „${card}“ ${command === 'move' ? `nach „${one(flags, 'list')}“` : 'geändert'}`, (data) => updateCard(data, ref, card, cardInput(flags)))
    }
    case 'done': {
      const ref = boardRef(flags, context)
      const card = need(flags, 'card')
      return write(`Karte „${card}“ erledigt`, (data) => {
        const board = findBoard(data, ref)
        const lists = data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort((a, b) => a.order - b.order)
        const last = lists.at(-1)
        if (!last) throw new ApiError('Das Board hat keine Liste.')
        return updateCard(data, ref, card, { ...cardInput(flags), list: last.id })
      })
    }
    case 'add-list': {
      const ref = boardRef(flags, context)
      const name = need(flags, 'name')
      const limit = one(flags, 'limit')
      return write(`Liste „${name}“`, (data) => addList(data, ref, name, { limit: limit ? Number(limit) : undefined }))
    }
    case 'create-board': {
      const name = need(flags, 'name')
      return write(`Board „${name}“`, (data) =>
        createBoard(data, { name, group: one(flags, 'group'), key: one(flags, 'key') ?? projectKey(context.cwd), color: one(flags, 'color'), lists: many(flags, 'list') }),
      )
    }
    case 'import': {
      const source = positional[0]
      if (!source) throw new ApiError('import braucht eine Datei (oder - für stdin).')
      const text = context.readInput(source)
      const ref = one(flags, 'board')
      return write('Projektstand importiert', (data) => importProject(data, text, ref))
    }
    case 'help':
    case '--help':
      return HELP
    default:
      throw new ApiError(`Unbekannter Befehl „${command}“. Hilfe: node kanban.mjs help`)
  }
}

/** Where the token file is looked for: KANBAN_TOKEN_FILE, else ~/.config/kanban/token. */
export function tokenFilePath(env: Record<string, string | undefined>): string | undefined {
  if (env.KANBAN_TOKEN_FILE?.trim()) return env.KANBAN_TOKEN_FILE.trim()
  const home = env.HOME?.trim() || env.USERPROFILE?.trim()
  return home ? join(home, '.config', 'kanban', 'token') : undefined
}

/** The token: KANBAN_TOKEN, else the first line of the token file. */
export function findToken(env: Record<string, string | undefined>): string | undefined {
  const fromEnv = env.KANBAN_TOKEN?.trim()
  if (fromEnv) return fromEnv
  const path = tokenFilePath(env)
  if (!path || !existsSync(path)) {
    if (env.KANBAN_TOKEN_FILE?.trim()) throw new ApiError(`KANBAN_TOKEN_FILE zeigt auf ${path}, aber die Datei gibt es nicht.`)
    return undefined
  }
  return firstLine(path)
}

function firstLine(path: string): string | undefined {
  return readFileSync(path, 'utf8').split(/\r?\n/).map((line) => line.trim()).find(Boolean)
}

/** The data repository: KANBAN_REPO, else the first line of ~/.config/kanban/repo. Never named here: this code is public, the repository is not. */
export function findRepository(env: Record<string, string | undefined>): { owner: string; repo: string } {
  const home = env.HOME?.trim() || env.USERPROFILE?.trim()
  const path = home ? join(home, '.config', 'kanban', 'repo') : undefined
  const value = env.KANBAN_REPO?.trim() || (path && existsSync(path) ? firstLine(path) : undefined)
  if (!value) throw new ApiError('Das Daten-Repo ist nicht angegeben. Hinterlege es als KANBAN_REPO=owner/repo oder in der Datei ~/.config/kanban/repo.')
  const [owner, repo, ...rest] = value.split('/')
  if (!owner || !repo || rest.length > 0) throw new ApiError('KANBAN_REPO muss die Form owner/repo haben.')
  return { owner, repo }
}

/** Without a token the requests go out without Authorization: a network secret of the session adds it. */
export function apiFromEnv(env: Record<string, string | undefined>): RemoteApi {
  const token = findToken(env) ?? ''
  const { owner, repo } = findRepository(env)
  return createGitHubApi({ owner, repo, token, branch: env.KANBAN_BRANCH?.trim() || 'main' })
}

const NO_TOKEN_HINT =
  'Kein Token gefunden oder ohne Zugriff. Möglich sind: ein Netzwerk-Secret der Cloud-Umgebung (Bearer, Website api.github.com, Pfad /repos/<owner>/<daten-repo>/), die Umgebungsvariable KANBAN_TOKEN oder die Datei ~/.config/kanban/token. Der Token braucht „Contents: Read and write“ auf dem Daten-Repo.'

export function errorMessage(error: unknown): string {
  if (error instanceof GitHubError) {
    if (/not enabled for this session/i.test(error.detail ?? '')) {
      return `${error.message}: Diese Claude-Session darf das Daten-Repo nicht erreichen. Füge das Daten-Repo (KANBAN_REPO) in den Projekteinstellungen als Repository hinzu (dann braucht es keinen Token), oder hinterlege den Token als KANBAN_TOKEN.`
    }
    if (error.kind === 'auth' || (error.kind === 'not-found' && error.status === 404)) return `${error.message.replace(/\.$/, '')}. ${NO_TOKEN_HINT} Stimmt KANBAN_REPO?`
    if (error.kind === 'not-found') return `${error.message}. Stimmen KANBAN_REPO und die Rechte des Tokens?`
    if (error.kind === 'rate-limit') return `${error.message}: zu viele Anfragen, bitte später noch einmal.${error.detail ? ` (${error.detail})` : ''}`
    if (error.kind === 'offline') return `${error.message} (api.github.com muss im Netzwerk erlaubt sein; hinter einem Proxy mit NODE_USE_ENV_PROXY=1 starten).`
  }
  return (error as Error)?.message ?? String(error)
}
