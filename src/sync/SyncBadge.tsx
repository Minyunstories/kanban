import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../ui/Icon'
import { useSync, type SyncState } from './SyncProvider'
import './sync.css'

export const SYNC_LABEL: Record<SyncState, string> = {
  unconfigured: 'Sync nicht eingerichtet',
  idle: 'Synchronisiert',
  pending: 'Änderungen ausstehend',
  running: 'Wird synchronisiert …',
  offline: 'Offline',
  error: 'Sync-Fehler',
}

const SYNC_ICON: Record<SyncState, IconName> = {
  unconfigured: 'cloudDash',
  idle: 'cloudCheck',
  pending: 'cloudUp',
  running: 'sync',
  offline: 'cloudOff',
  error: 'alert',
}

/** The sync state as a small icon (the words are its label and tooltip); leads to the settings. */
export function SyncBadge() {
  const sync = useSync()
  if (!sync) return null
  return (
    <Link to="/einstellungen" className={`sync-status sync-${sync.state}`} aria-label={`Sync: ${SYNC_LABEL[sync.state]}`} title={SYNC_LABEL[sync.state]}>
      <Icon name={SYNC_ICON[sync.state]} size={22} />
    </Link>
  )
}
