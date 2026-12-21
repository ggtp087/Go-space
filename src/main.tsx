import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The app's fonts, self-hosted (SIL OFL 1.1) — the same families, weights and
// unicode ranges the app used to load from Google Fonts. Bundled into dist/,
// so pages and PDF reports need no third-party font request.
import '@fontsource/ibm-plex-sans-thai/400.css'
import '@fontsource/ibm-plex-sans-thai/500.css'
import '@fontsource/ibm-plex-sans-thai/600.css'
import '@fontsource/ibm-plex-sans-thai/700.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/700.css'
import './index.css'
import App from './App.tsx'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element not found')
const root = createRoot(rootElement)

// Dev-only self-checks (no test runner yet) — tree-shaken out of production builds.
if (import.meta.env.DEV) {
  void import('./i18n/personName.devcheck').then(({ runPersonNameChecks }) => runPersonNameChecks())
}

// Render at once: the sign-in pages need no data. The results for every year
// need a session, so they load after sign-in (components/auth/ApiDataGate).
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
)
