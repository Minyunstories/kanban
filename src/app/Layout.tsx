import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { SyncBadge } from '../sync/SyncBadge'
import { Icon } from '../ui/Icon'
import './layout.css'

export function Layout({ children }: { children: ReactNode }) {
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
          <SyncBadge />
          <NavLink to="/einstellungen" className="topbar-link icon-only" aria-label="Einstellungen" title="Einstellungen">
            <Icon name="settings" size={20} />
          </NavLink>
        </nav>
      </header>
      <main className="main">{children}</main>
    </div>
  )
}
