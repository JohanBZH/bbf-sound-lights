import { useState } from 'react'
import { cn } from '../lib/utils'
import Notes from './Notes'
import VotePanel from './VotePanel'
import TargetPanel from './TargetPanel'

type Tab = 'notes' | 'vote' | 'target'

const TABS: { id: Tab; label: string }[] = [
  { id: 'notes', label: 'Notes' },
  { id: 'vote', label: 'Vote' },
  { id: 'target', label: 'Cible' }
]

// FR27: the Notes block is a tabbed panel: the notes, and one tab per way of playing with
// the public. Same tab pattern as DeckModeTabs.
export default function NotesVotePanel(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('notes')

  return (
    <div className="flex h-full w-full flex-col gap-1">
      <div className="flex gap-1" role="tablist" aria-label="Notes, vote and target">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`side-tab-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              'rounded-md px-3 py-1 text-xs font-medium uppercase tracking-wide transition-colors',
              tab === id ? 'bg-white/15 text-text' : 'text-text-muted hover:bg-white/10'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1" role="tabpanel">
        {tab === 'notes' ? <Notes /> : tab === 'vote' ? <VotePanel /> : <TargetPanel />}
      </div>
    </div>
  )
}
