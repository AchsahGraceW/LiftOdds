import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist/wght.css'
import './index.css'
import App from './App.tsx'
import { Broken } from './Broken'
import { fromOldLink } from './lib/nav'

const path = fromOldLink(location.hash)
if (path) history.replaceState(null, '', path)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Broken>
      <App />
    </Broken>
  </StrictMode>,
)

// Installable, and readable with no signal. Skipped in dev so stale caches never hide changes.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* the app works without it */
    })
  })
}
