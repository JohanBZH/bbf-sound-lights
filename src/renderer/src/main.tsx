import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import VoteDisplay from './ui/VoteDisplay'
import ErrorBoundary from './ui/ErrorBoundary'
import { installGlobalErrorHandlers } from './lib/globalErrorHandlers'

// The audience display is the same renderer bundle opened with ?display=vote in its own
// BrowserWindow (see createVoteDisplayWindow in src/main/index.ts).
const isVoteDisplay = new URLSearchParams(window.location.search).get('display') === 'vote'

// The audience window has no operator to read a notice, so it only gets the boundary.
if (!isVoteDisplay) {
  installGlobalErrorHandlers()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{isVoteDisplay ? <VoteDisplay /> : <App />}</ErrorBoundary>
  </StrictMode>
)
