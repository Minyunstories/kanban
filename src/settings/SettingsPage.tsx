import { useState } from 'react'
import type { KanbanSnapshot } from '../app/useKanban'
import { downloadBackup } from '../sync/backup'
import { SyncSection } from './SyncSection'
import './settings.css'

export function SettingsPage({ data }: { data: KanbanSnapshot }) {
  const [backup, setBackup] = useState<'idle' | 'packing' | 'failed'>('idle')
  const download = async () => {
    setBackup('packing')
    try {
      await downloadBackup()
      setBackup('idle')
    } catch {
      setBackup('failed')
    }
  }
  const images = data.cards.reduce((sum, c) => sum + (c.images?.length ?? 0), 0)

  return (
    <div className="page settings-page">
      <header className="page-head">
        <h1>Einstellungen</h1>
      </header>
      <SyncSection />
      <section className="settings-section" aria-labelledby="tips-heading">
        <h2 id="tips-heading">Gut zu wissen</h2>
        <ul className="tips">
          <li>
            <strong>Ziehen:</strong> Karten und Listen mit der Maus ziehen. Auf dem Handy erst kurz gedrückt halten, dann ziehen. Listen fasst du an ihrer Überschrift an.
          </li>
          <li>
            <strong>Schnell eintragen:</strong> „Trailer schneiden !1 bis 24.12.“ legt eine Karte mit hoher Priorität und Deadline an. Auch <em>!2</em>, <em>!3</em>, „bis morgen“.
          </li>
          <li>
            <strong>Screenshots:</strong> in einer offenen Karte einfach <kbd>Strg</kbd>+<kbd>V</kbd> drücken oder das Bild hineinziehen. Bilder werden verkleinert, damit der Abgleich schnell
            bleibt.
          </li>
          <li>
            <strong>Auf dem Handy installieren:</strong> im Browser-Menü „Zum Startbildschirm hinzufügen“. Die App läuft dann auch offline.
          </li>
        </ul>
      </section>
      <section className="settings-section" aria-labelledby="backup-heading">
        <h2 id="backup-heading">Sicherung</h2>
        <p className="muted small">
          {data.boards.length} {data.boards.length === 1 ? 'Board' : 'Boards'}, {data.cards.length} {data.cards.length === 1 ? 'Karte' : 'Karten'}, {images}{' '}
          {images === 1 ? 'Bild' : 'Bilder'}. Die ZIP-Datei enthält alles in derselben Form wie im Repository, ohne Zugangsschlüssel.
        </p>
        <div className="button-row">
          <button onClick={() => void download()} disabled={backup === 'packing'}>
            {backup === 'packing' ? 'Wird gepackt …' : 'Sicherung herunterladen'}
          </button>
        </div>
        {backup === 'failed' && (
          <p className="status-error" role="alert">
            Die Sicherung konnte nicht erstellt werden.
          </p>
        )}
      </section>
    </div>
  )
}
