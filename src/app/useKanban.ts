import { useEffect, useState } from 'react'
import { CHANGED_EVENT, listLive, readEverything, SYNCED_EVENT } from '../storage/db'
import { clearUnusedImages } from '../sync/engine'
import { byOrder } from '../storage/records'
import type { Board, Card, Group, List } from '../model/types'

export interface KanbanSnapshot {
  loaded: boolean
  groups: Group[]
  boards: Board[]
  lists: List[]
  /** All cards that are not deleted, archived ones included. */
  cards: Card[]
}

const EMPTY: KanbanSnapshot = { loaded: false, groups: [], boards: [], lists: [], cards: [] }

async function load(): Promise<KanbanSnapshot> {
  const [groups, boards, lists, cards] = await Promise.all([listLive('groups'), listLive('boards'), listLive('lists'), listLive('cards')])
  return { loaded: true, groups: groups.sort(byOrder), boards: boards.sort(byOrder), lists: lists.sort(byOrder), cards: cards.sort(byOrder) }
}

/** Everything that is not deleted, fresh after every change here or from another device. */
export function useKanban(): KanbanSnapshot {
  const [data, setData] = useState<KanbanSnapshot>(EMPTY)
  useEffect(() => {
    let alive = true
    let version = 0
    const refresh = () => {
      const mine = ++version
      void load().then((next) => {
        if (alive && mine === version) setData(next)
      })
    }
    refresh()
    // Pictures nothing uses any more (deleted a while ago) leave this device.
    void readEverything().then((all) => clearUnusedImages(all))
    window.addEventListener(CHANGED_EVENT, refresh)
    window.addEventListener(SYNCED_EVENT, refresh)
    return () => {
      alive = false
      window.removeEventListener(CHANGED_EVENT, refresh)
      window.removeEventListener(SYNCED_EVENT, refresh)
    }
  }, [])
  return data
}
