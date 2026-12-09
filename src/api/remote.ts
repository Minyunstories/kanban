import type { Base } from '../model/types'
import { classifyPath, filesToRecords, MARKER_PATH, RECORD_STORES, recordsToFiles, type AllRecords } from '../sync/files'
import { GitHubError, type RemoteApi } from '../sync/github'
import type { OpResult } from './ops'

/**
 * Reads the app's data repository and writes changed records back as one commit, the way another
 * device would: the app merges per record and the newer updatedAt wins, so nothing else is overwritten.
 */

export interface Snapshot {
  commit: string
  tree: string
  /** Record files: path to text. */
  files: Map<string, string>
  data: AllRecords
}

export async function readSnapshot(api: RemoteApi): Promise<Snapshot> {
  const head = await api.getHead()
  // GitHub answers 404 both for a missing branch and for a private repository it does not let you see.
  if (!head) throw new GitHubError('auth', 'Das Daten-Repository ist nicht lesbar (kein Zugriff) oder hat den Branch nicht (KANBAN_BRANCH, Standard main)')
  const tree = await api.getTree(head.tree)
  if (!tree.has(MARKER_PATH)) throw new GitHubError('not-found', `Im Daten-Repository fehlt ${MARKER_PATH}. Ist es das Repository, das die Kanban-App abgleicht?`)
  const files = new Map<string, string>()
  const decoder = new TextDecoder()
  await Promise.all(
    [...tree].filter(([path]) => classifyPath(path)).map(async ([path, sha]) => files.set(path, decoder.decode(await api.getBlob(sha)))),
  )
  const { unreadable, ...data } = filesToRecords(files)
  for (const path of unreadable) files.delete(path)
  return { commit: head.commit, tree: head.tree, files, data }
}

/** A time later than the record's last one, and later than any stamp before it in this run. */
function stamper() {
  let last = ''
  return (previous: string | undefined) => {
    const floor = [previous ?? '', last].sort().pop()!
    const now = new Date().toISOString()
    last = now > floor ? now : new Date(Date.parse(floor) + 1).toISOString()
    return last
  }
}

/** The records with the changes put in, each changed one freshly stamped. */
export function withChanges(data: AllRecords, changes: Partial<AllRecords>): { data: AllRecords; changed: number } {
  const stamp = stamper()
  const next: AllRecords = { ...data }
  let changed = 0
  for (const store of RECORD_STORES) {
    const incoming = (changes[store] ?? []) as Base[]
    if (!incoming.length) continue
    const records = new Map((data[store] as Base[]).map((r) => [r.id, r]))
    for (const record of incoming) {
      const old = records.get(record.id)
      records.set(record.id, { ...record, updatedAt: stamp(old?.updatedAt) })
      changed++
    }
    ;(next as unknown as Record<string, Base[]>)[store] = [...records.values()]
  }
  return { data: next, changed }
}

export interface RunOutcome {
  result: unknown
  commit?: string
  changedRecords: number
  dryRun?: boolean
}

/**
 * Runs an operation against the latest state and commits what it changed. When the app (or another
 * session) pushed in between, it starts over on the new state, a few times.
 */
export async function runOperation(api: RemoteApi, operation: (data: AllRecords) => OpResult, options: { message: string; dryRun?: boolean; attempts?: number }): Promise<RunOutcome> {
  const attempts = options.attempts ?? 5
  for (let attempt = 1; ; attempt++) {
    const snapshot = await readSnapshot(api)
    const { changes, result } = operation(snapshot.data)
    const { data, changed } = withChanges(snapshot.data, changes)
    if (changed === 0) return { result, changedRecords: 0 }
    if (options.dryRun) return { result, changedRecords: changed, dryRun: true }
    const inline = new Map<string, string>()
    for (const [path, text] of recordsToFiles(data)) if (snapshot.files.get(path) !== text) inline.set(path, text)
    if (inline.size === 0) return { result, changedRecords: 0 }
    try {
      const done = await api.commit({ parent: snapshot.commit, baseTree: snapshot.tree, write: new Map(), inline, remove: [], message: options.message })
      return { result, commit: done.commit, changedRecords: changed }
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'conflict' && attempt < attempts) continue
      throw error
    }
  }
}
