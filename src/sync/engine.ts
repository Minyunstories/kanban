import { deleteImages, getImage, imageIds, loadBase, mergeIncoming, putImage, readEverything, saveBase, SYNCED_EVENT } from '../storage/db'
import type { AllRecords } from './files'
import { classifyPath, filesToRecords, imageIdOf, imagePath, MARKER_PATH, recordsToFiles } from './files'
import { GitHubError, type RemoteApi } from './github'
import { gitBlobSha } from './hash'
import { planSync, type ShaMap } from './plan'

export interface SyncResult {
  /** Files uploaded to or removed from the repository. */
  pushed: number
  /** Records on this device that changed because of the repository. */
  pulled: number
}

const MAX_ATTEMPTS = 3
const COMMIT_MESSAGE = 'Kanban: Synchronisation'
/** A picture that belongs to no card yet (just added) is kept at least this long. */
const FRESH_IMAGE_MS = 60 * 60_000
const MARKER_CONTENT = '{\n  "format": 1\n}\n'
const INLINE_FILE_LIMIT = 200_000
const INLINE_TOTAL_LIMIT = 2_000_000

async function hashAll(files: Map<string, string>): Promise<ShaMap> {
  return new Map(await Promise.all([...files].map(async ([path, text]) => [path, await gitBlobSha(text)] as const)))
}

async function once(api: RemoteApi): Promise<SyncResult> {
  const head = await api.getHead()
  const tree = head ? await api.getTree(head.tree) : new Map<string, string>()
  const remote: ShaMap = new Map([...tree].filter(([path]) => classifyPath(path)))
  // Without the marker the repository is new or was emptied by hand: start over, which only adds.
  const initialised = tree.has(MARKER_PATH)
  let base = (initialised && (await loadBase(api.id))) || new Map<string, string>()

  const local = await hashAll(recordsToFiles(await readEverything()))
  const plan = planSync(base, local, remote)

  // 1. Bring the repository's records here. Every record is merged on its own (newer wins),
  //    so it does not matter what changed on this device in the meantime.
  const fetch = [...plan.pull, ...plan.conflicts]
  const skipped = new Set<string>()
  let pulled = 0
  if (fetch.length > 0 || plan.deleteLocal.length > 0) {
    const texts = new Map<string, string>()
    for (const path of fetch) texts.set(path, new TextDecoder().decode(await api.getBlob(remote.get(path)!)))
    const incoming = filesToRecords(texts)
    for (const path of incoming.unreadable) skipped.add(path)
    pulled = await mergeIncoming(incoming)
    const progress = new Map(base)
    for (const path of fetch) if (!skipped.has(path)) progress.set(path, remote.get(path)!)
    // A file removed there only means its records live elsewhere now; records die by tombstone.
    for (const path of plan.deleteLocal) progress.delete(path)
    await saveBase(api.id, progress)
    base = progress
    if (pulled > 0) window.dispatchEvent(new Event(SYNCED_EVENT))
  }

  // 2. Send what differs, as one commit.
  const everything = await readEverything()
  const current = recordsToFiles(everything)
  const currentSha = await hashAll(current)
  const known = new Set(tree.values())
  const write = new Map<string, string>()
  const inline = new Map<string, string>()
  let inlineBytes = 0
  for (const [path, sha] of currentSha) {
    if (remote.get(path) === sha || skipped.has(path)) continue
    const text = current.get(path)!
    if (known.has(sha)) write.set(path, sha)
    else if (text.length <= INLINE_FILE_LIMIT && inlineBytes + text.length <= INLINE_TOTAL_LIMIT) {
      inline.set(path, text)
      inlineBytes += text.length
    } else write.set(path, await api.createBlob(text))
  }
  // A file is removed only when this device has taken over exactly what is in it.
  const remove = [...remote.keys()].filter((path) => !currentSha.has(path) && !skipped.has(path) && base.get(path) === remote.get(path))
  // Pictures: every card's pictures in both places, pictures of no card nowhere.
  const pictures = await syncImages(api, tree, everything)
  for (const [path, sha] of pictures.write) write.set(path, sha)
  remove.push(...pictures.remove)
  if (pictures.pulled > 0) {
    pulled += pictures.pulled
    window.dispatchEvent(new Event(SYNCED_EVENT))
  }
  const pushed = write.size + inline.size + remove.length
  if (!initialised) inline.set(MARKER_PATH, MARKER_CONTENT)
  if (write.size + inline.size + remove.length > 0) {
    await api.commit({ parent: head?.commit ?? null, baseTree: head?.tree ?? null, write, inline, remove, message: COMMIT_MESSAGE })
  }

  // 3. Remember what both sides now agree on.
  const agreed = new Map(currentSha)
  for (const path of skipped) {
    const before = base.get(path)
    if (before === undefined) agreed.delete(path)
    else agreed.set(path, before)
  }
  await saveBase(api.id, agreed)
  return { pushed, pulled }
}

/**
 * One synchronisation with the repository. Safe to repeat: a run that fails anywhere leaves
 * local data intact, and the next run picks up where things stand.
 */
export async function runSync(api: RemoteApi): Promise<SyncResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await once(api)
    } catch (error) {
      // Another device pushed in the meantime: look again.
      if (!(error instanceof GitHubError) || error.kind !== 'conflict' || attempt >= MAX_ATTEMPTS) throw error
    }
  }
}

/** The pictures cards refer to (archived cards included): id to type. */
export function referencedImages(all: AllRecords): Map<string, string> {
  const result = new Map<string, string>()
  for (const card of all.cards) if (!card.deleted) for (const image of card.images ?? []) result.set(image.id, image.type)
  for (const board of all.boards) if (!board.deleted && board.image) result.set(board.image.id, board.image.type)
  return result
}

async function syncImages(api: RemoteApi, tree: Map<string, string>, all: AllRecords) {
  const wanted = referencedImages(all)
  const remote = new Map<string, string>()
  for (const path of tree.keys()) {
    const id = imageIdOf(path)
    if (id) remote.set(id, path)
  }
  const local = new Set(await imageIds())
  const write = new Map<string, string>()
  const remove: string[] = []
  let pulled = 0
  for (const [id, type] of wanted) {
    if (local.has(id) && !remote.has(id)) {
      const image = await getImage(id)
      if (image) write.set(imagePath(id, type), await api.createBlob(image.data))
    } else if (!local.has(id) && remote.has(id)) {
      const data = await api.getBlob(tree.get(remote.get(id)!)!)
      await putImage({ id, type, data, addedAt: Date.now() })
      pulled++
    }
  }
  for (const [id, path] of remote) if (!wanted.has(id)) remove.push(path)
  await clearUnusedImages(all, wanted)
  return { write, remove, pulled }
}

/**
 * Removes pictures no card or board uses any more from this device. A picture is kept for an
 * hour after it came here, so a fresh one is not lost before its card is saved and „Rückgängig“ works.
 */
export async function clearUnusedImages(all: AllRecords, wanted = referencedImages(all), now = Date.now()): Promise<number> {
  const stale: string[] = []
  for (const id of await imageIds()) {
    if (wanted.has(id)) continue
    const image = await getImage(id)
    if (image && now - image.addedAt > FRESH_IMAGE_MS) stale.push(id)
  }
  await deleteImages(stale)
  return stale.length
}
