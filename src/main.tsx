import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource/plus-jakarta-sans/latin-400.css'
import '@fontsource/plus-jakarta-sans/latin-500.css'
import '@fontsource/plus-jakarta-sans/latin-600.css'
import '@fontsource/plus-jakarta-sans/latin-700.css'
import '@fontsource/plus-jakarta-sans/latin-800.css'
import './styles/theme.css'
import { registerSW } from 'virtual:pwa-register'
import { AppRoutes } from './App'
import { announceUpdate, UpdateNotice } from './app/UpdateNotice'
import { SyncProvider } from './sync/SyncProvider'
import { UndoToast } from './ui/undo'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <SyncProvider>
        <AppRoutes />
        <UpdateNotice />
        <UndoToast />
      </SyncProvider>
    </HashRouter>
  </React.StrictMode>,
)

// Offline use and installation. A new version is offered, never forced.
if ('serviceWorker' in navigator) {
  const applyUpdate = registerSW({
    onNeedRefresh() {
      announceUpdate(() => void applyUpdate(true))
    },
  })
}
