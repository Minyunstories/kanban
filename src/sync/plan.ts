export type ShaMap = Map<string, string>

export interface Plan {
  /** Changed or new here: upload. */
  push: string[]
  /** Changed or new in the repository: download. */
  pull: string[]
  /** Deleted here, untouched in the repository. */
  deleteRemote: string[]
  /** Deleted in the repository, untouched here. */
  deleteLocal: string[]
  /** Changed differently on both sides. */
  conflicts: string[]
}

/**
 * Compares the files here and in the repository against the last synced state.
 * A change always beats a deletion, so nothing written is ever dropped.
 */
export function planSync(base: ShaMap, local: ShaMap, remote: ShaMap): Plan {
  const plan: Plan = { push: [], pull: [], deleteRemote: [], deleteLocal: [], conflicts: [] }
  const paths = [...new Set([...base.keys(), ...local.keys(), ...remote.keys()])].sort()

  for (const path of paths) {
    const b = base.get(path)
    const l = local.get(path)
    const r = remote.get(path)
    if (l === r) continue
    if (l === undefined) {
      // Missing here: deleted here (if the repository is untouched) or new there.
      if (r === b) plan.deleteRemote.push(path)
      else plan.pull.push(path)
    } else if (r === undefined) {
      if (l === b) plan.deleteLocal.push(path)
      else plan.push.push(path)
    } else if (r === b) {
      plan.push.push(path)
    } else if (l === b) {
      plan.pull.push(path)
    } else {
      plan.conflicts.push(path)
    }
  }
  return plan
}
