import { useState } from 'react'
import { cn } from '../lib/utils'
import Notes from './Notes'
import VotePanel from './VotePanel'

type Tab = 'notes' | 'vote'

const TABS: { id: Tab; label: string }[] = [
  { id: 'notes', label: 'Notes' },
  { id: 'vote', label: 'Vote' }
]

// FR27: the Notes block becomes a two-tab panel. Same tab pattern as DeckModeTabs.
export default function NotesVotePanel(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('notes')

  return (
    <div className="flex h-full w-full flex-col gap-1">
      <div className="flex gap-1" role="tablist" aria-label="Notes and vote">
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
        {tab === 'notes' ? <Notes /> : <VotePanel />}
      </div>
    </div>
  )
}
