import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CHANGED_EVENT, clearBases } from '../storage/db'
import { runSync } from './engine'
import { createGitHubApi, GitHubError, type GitHubErrorKind, type RemoteApi } from './github'
import { clearSettings, loadSettings, saveSettings, type SyncSettings } from './settings'

export type SyncState = 'unconfigured' | 'idle' | 'pending' | 'running' | 'offline' | 'error'

interface SyncContextValue {
  state: SyncState
  errorKind: GitHubErrorKind | null
  settings: SyncSettings | null
  lastSync: number | null
  syncNow(): void
  save(settings: SyncSettings): Promise<void>
  disconnect(): Promise<void>
  test(settings: SyncSettings): Promise<'ok' | GitHubErrorKind>
}

const SyncContext = createContext<SyncContextValue | null>(null)

/** Null when the app runs without the provider (e.g. in isolated tests). */
export function useSync(): SyncContextValue | null {
  return useContext(SyncContext)
}

interface Props {
  children: ReactNode
  createApi?: (settings: SyncSettings) => RemoteApi
  /** Pause after the last local change before a run, in ms. */
  changeDelay?: number
  /** First pause before a failed run is repeated, in ms. Doubles up to 15 minutes. */
  retryDelay?: number
}

const MAX_RETRY = 15 * 60_000

export function SyncProvider({ children, createApi = createGitHubApi, changeDelay = 5_000, retryDelay = 60_000 }: Props) {
  const [settings, setSettings] = useState<SyncSettings | null>(() => loadSettings())
  const [state, setState] = useState<SyncState>(() => (loadSettings() ? 'pending' : 'unconfigured'))
  const [errorKind, setErrorKind] = useState<GitHubErrorKind | null>(null)
  const [lastSync, setLastSync] = useState<number | null>(null)

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const createApiRef = useRef(createApi)
  createApiRef.current = createApi
  const running = useRef(false)
  const dirty = useRef(false)
  const wanted = useRef(false)
  const blocked = useRef(false)
  const failures = useRef(0)
  const pauseUntil = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const alive = useRef(true)

  const run = useCallback(
    async (manual: boolean) => {
      const current = settingsRef.current
      if (!current) return
      if (running.current) {
        wanted.current = true
        return
      }
      // A rejected token or a missing repository will not fix itself.
      if (blocked.current && !manual) return
      if (!manual && Date.now() < pauseUntil.current) return
      clearTimeout(timer.current)
      running.current = true
      dirty.current = false
      wanted.current = false
      if (alive.current) setState('running')

      let next: SyncState = 'idle'
      let retryIn: number | null = null
      try {
        await runSync(createApiRef.current(current))
        failures.current = 0
        pauseUntil.current = 0
        blocked.current = false
        if (alive.current) {
          setErrorKind(null)
          setLastSync(Date.now())
        }
      } catch (error) {
        const kind = error instanceof GitHubError ? error.kind : 'other'
        next = kind === 'offline' ? 'offline' : 'error'
        if (kind === 'auth' || kind === 'not-found') blocked.current = true
        else retryIn = Math.min(retryDelay * 2 ** failures.current++, MAX_RETRY)
        if (alive.current) setErrorKind(kind)
      } finally {
        running.current = false
      }

      if (!alive.current) return
      if (settingsRef.current !== current) {
        pauseUntil.current = 0
        if (settingsRef.current) void run(true)
        return
      }
      if (next === 'idle' && (dirty.current || wanted.current)) {
        setState('pending')
        timer.current = setTimeout(() => void run(false), changeDelay)
      } else {
        setState(next)
        if (retryIn !== null) {
          pauseUntil.current = Date.now() + retryIn
          timer.current = setTimeout(() => void run(false), retryIn + 5)
        }
      }
    },
    [changeDelay, retryDelay],
  )

  // Start, local changes, coming back online or into view.
  useEffect(() => {
    alive.current = true
    if (settingsRef.current) void run(false)

    const onChanged = () => {
      if (!settingsRef.current) return
      dirty.current = true
      if (running.current) return
      setState((current) => (current === 'error' || current === 'offline' ? current : 'pending'))
      if (blocked.current || Date.now() < pauseUntil.current) return
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void run(false), changeDelay)
    }
    const onOnline = () => {
      pauseUntil.current = 0
      void run(false)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void run(false)
      // Leaving the app (closing the tab on the phone): send what is waiting right away.
      else if (dirty.current) void run(false)
    }
    window.addEventListener(CHANGED_EVENT, onChanged)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive.current = false
      clearTimeout(timer.current)
      window.removeEventListener(CHANGED_EVENT, onChanged)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [run, changeDelay])

  const value = useMemo<SyncContextValue>(
    () => ({
      state,
      errorKind,
      settings,
      lastSync,
      syncNow: () => void run(true),
      async save(next) {
        const previous = settingsRef.current
        if (previous && (previous.owner !== next.owner || previous.repo !== next.repo)) await clearBases()
        saveSettings(next)
        settingsRef.current = next
        blocked.current = false
        failures.current = 0
        pauseUntil.current = 0
        setSettings(next)
        await run(true)
      },
      async disconnect() {
        clearTimeout(timer.current)
        clearSettings()
        settingsRef.current = null
        setSettings(null)
        setErrorKind(null)
        setState('unconfigured')
        await clearBases()
      },
      async test(candidate) {
        try {
          await createApiRef.current(candidate).getHead()
          return 'ok'
        } catch (error) {
          return error instanceof GitHubError ? error.kind : 'other'
        }
      },
    }),
    [state, errorKind, settings, lastSync, run],
  )

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}
