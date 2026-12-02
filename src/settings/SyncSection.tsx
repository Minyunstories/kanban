import { useState } from 'react'
import type { GitHubErrorKind } from '../sync/github'
import { maskToken, parseRepository } from '../sync/settings'
import { SYNC_LABEL } from '../sync/SyncBadge'
import { useSync } from '../sync/SyncProvider'

export const ERROR_TEXT: Record<GitHubErrorKind, string> = {
  auth: 'Der Zugangsschlüssel wurde abgelehnt. Prüfe, ob er noch gültig ist und Lese- und Schreibrechte auf die Inhalte dieses Repositorys hat.',
  'not-found': 'Repository nicht gefunden. Prüfe den Namen und ob der Zugangsschlüssel für dieses Repository gilt.',
  offline: 'GitHub ist gerade nicht erreichbar. Deine Änderungen bleiben auf diesem Gerät und werden später übertragen.',
  'rate-limit': 'GitHub bremst gerade. Der nächste Versuch folgt automatisch.',
  conflict: 'Das Repository wurde gleichzeitig von einem anderen Gerät geändert. Der nächste Versuch folgt automatisch.',
  other: 'Die Synchronisation ist fehlgeschlagen. Der nächste Versuch folgt automatisch.',
}

export function SyncSection() {
  const sync = useSync()
  const saved = sync?.settings
  const [repository, setRepository] = useState(saved ? `${saved.owner}/${saved.repo}` : '')
  const [token, setToken] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!sync) return null

  const candidate = () => {
    const parsed = parseRepository(repository)
    const useToken = token.trim() || saved?.token || ''
    if (!parsed) {
      setMessage({ ok: false, text: 'Gib das Repository als „Name/Repository“ oder als GitHub-Link an.' })
      return null
    }
    if (!useToken) {
      setMessage({ ok: false, text: 'Es fehlt der Zugangsschlüssel.' })
      return null
    }
    return { ...parsed, token: useToken }
  }

  const test = async () => {
    const values = candidate()
    if (!values) return
    setBusy(true)
    setMessage(null)
    const result = await sync.test(values)
    setBusy(false)
    setMessage(result === 'ok' ? { ok: true, text: 'Verbindung steht.' } : { ok: false, text: ERROR_TEXT[result] })
  }

  const save = async () => {
    const values = candidate()
    if (!values) return
    setBusy(true)
    setMessage(null)
    setToken('')
    await sync.save(values)
    setBusy(false)
  }

  return (
    <section className="settings-section" aria-labelledby="sync-heading">
      <h2 id="sync-heading">Synchronisation</h2>
      <p className="muted small">
        Deine Boards werden mit deinem privaten GitHub-Repository abgeglichen, so sind sie auf jedem Gerät da. Der Zugangsschlüssel bleibt nur in diesem Browser.
      </p>
      <p className={`sync-current sync-${sync.state}`}>
        <span className="sync-dot" aria-hidden="true" />
        {SYNC_LABEL[sync.state]}
        {sync.lastSync && sync.state !== 'running'
          ? `, zuletzt um ${new Date(sync.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`
          : ''}
      </p>
      {(sync.state === 'error' || sync.state === 'offline') && sync.errorKind && (
        <p className="status-error" role="alert">
          {ERROR_TEXT[sync.errorKind]}
        </p>
      )}
      <label className="field">
        <span>Repository</span>
        <input
          type="text"
          value={repository}
          placeholder="z. B. Minyunstories/KanbanContents"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => setRepository(event.target.value)}
        />
      </label>
      <label className="field">
        <span>Zugangsschlüssel</span>
        <input
          type="password"
          value={token}
          placeholder={saved ? 'Neuen Schlüssel eingeben, um ihn zu ersetzen' : 'github_pat_…'}
          autoComplete="off"
          onChange={(event) => setToken(event.target.value)}
        />
      </label>
      {saved && <p className="muted small">Gespeichert: {maskToken(saved.token)}</p>}
      {message && (
        <p className={message.ok ? 'sync-ok' : 'status-error'} role="status">
          {message.text}
        </p>
      )}
      <div className="button-row">
        <button onClick={() => void test()} disabled={busy}>
          Verbindung testen
        </button>
        <button className="primary" onClick={() => void save()} disabled={busy}>
          Speichern
        </button>
        {saved && (
          <>
            <button onClick={sync.syncNow} disabled={sync.state === 'running'}>
              Jetzt synchronisieren
            </button>
            <button className="ghost danger" onClick={() => void sync.disconnect()}>
              Trennen
            </button>
          </>
        )}
      </div>
      <details className="help">
        <summary>So bekommst du einen Zugangsschlüssel</summary>
        <ol>
          <li>
            Auf GitHub: Settings → Developer settings → Personal access tokens → <strong>Fine-grained tokens</strong> → „Generate new token“.
          </li>
          <li>Bei „Repository access“ nur dein Daten-Repository auswählen.</li>
          <li>Bei „Permissions“ → „Contents“ auf „Read and write“ stellen.</li>
          <li>Den Schlüssel kopieren und hier einfügen. Auf jedem Gerät einmal.</li>
        </ol>
      </details>
    </section>
  )
}
