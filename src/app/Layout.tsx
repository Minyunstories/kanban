import { useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { SHORTCUTS, useKeys } from '../ui/useKeys'
import { SyncBadge } from '../sync/SyncBadge'
import { Icon } from '../ui/Icon'
import './layout.css'

export function Layout({ children, urgent = 0 }: { children: ReactNode; urgent?: number }) {
  const navigate = useNavigate()
  const [help, setHelp] = useState(false)
  useKeys({ h: () => navigate('/'), d: () => navigate('/faellig'), '?': () => setHelp(true) })
  return (
    <div className="layout">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Kanban, zur Übersicht">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>Kanban</span>
        </Link>
        <nav className="topbar-nav" aria-label="Bereiche">
          <NavLink to="/" end className="topbar-link">
            <Icon name="home" size={20} />
            <span>Boards</span>
          </NavLink>
          <NavLink to="/faellig" className="topbar-link" title="Fällige Karten aus allen Boards">
            <Icon name="clock" size={20} />
            <span>Fällig</span>
            {urgent > 0 && (
              <b className="topbar-badge" aria-label={`${urgent} überfällig oder heute`}>
                {urgent}
              </b>
            )}
          </NavLink>
          <SyncBadge />
          <NavLink to="/einstellungen" className="topbar-link icon-only" aria-label="Einstellungen" title="Einstellungen">
            <Icon name="settings" size={20} />
          </NavLink>
        </nav>
      </header>
      <main className="main">{children}</main>
      {help && (
        <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setHelp(false)} onKeyDown={(e) => e.key === 'Escape' && setHelp(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Tastenkürzel">
            <h2>Tastenkürzel</h2>
            <dl className="shortcuts">
              {SHORTCUTS.map(([key, text]) => (
                <div key={key}>
                  <dt>
                    <kbd>{key}</kbd>
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <div className="dialog-actions">
              <button type="button" className="primary" autoFocus onClick={() => setHelp(false)}>
                Schließen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
