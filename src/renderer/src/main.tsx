import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import VoteDisplay from './ui/VoteDisplay'

// The audience display is the same renderer bundle opened with ?display=vote in its own
// BrowserWindow (see createVoteDisplayWindow in src/main/index.ts).
const isVoteDisplay = new URLSearchParams(window.location.search).get('display') === 'vote'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isVoteDisplay ? <VoteDisplay /> : <App />}</StrictMode>
)
