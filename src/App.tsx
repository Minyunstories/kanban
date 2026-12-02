import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './app/Layout'
import { useKanban } from './app/useKanban'
import { BoardPage } from './board/BoardPage'
import { DashboardPage } from './dashboard/DashboardPage'
import { SettingsPage } from './settings/SettingsPage'
import { BLOCKED_EVENT } from './storage/db'

export function AppRoutes() {
  const data = useKanban()
  const blocked = useBlocked()
  if (!data.loaded) {
    return blocked ? (
      <p className="blocked-notice" role="alert">
        Die App ist noch in einem anderen Fenster oder Tab mit einer älteren Version geöffnet. Bitte schließe es, dann geht es hier weiter.
      </p>
    ) : null
  }
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage data={data} />} />
        <Route path="/board/:id" element={<BoardPage data={data} />} />
        <Route path="/einstellungen" element={<SettingsPage data={data} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

function useBlocked(): boolean {
  const [blocked, setBlocked] = useState(false)
  useEffect(() => {
    const onBlocked = () => setBlocked(true)
    window.addEventListener(BLOCKED_EVENT, onBlocked)
    return () => window.removeEventListener(BLOCKED_EVENT, onBlocked)
  }, [])
  return blocked
}
