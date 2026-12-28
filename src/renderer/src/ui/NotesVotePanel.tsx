import { useState } from 'react'
import { cn } from '../lib/utils'
import Notes from './Notes'
import VotePanel from './VotePanel'
import TargetPanel from './TargetPanel'
import AmbientPanel from './AmbientPanel'

type Tab = 'notes' | 'vote' | 'target' | 'ambient'

const TABS: { id: Tab; label: string; Panel: () => React.JSX.Element }[] = [
  { id: 'notes', label: 'Notes', Panel: Notes },
  { id: 'vote', label: 'Applaudimètre', Panel: VotePanel },
  { id: 'target', label: 'Cible', Panel: TargetPanel },
  { id: 'ambient', label: 'Ambiance', Panel: AmbientPanel }
]

// FR27: the Notes block is a tabbed panel: the notes, and one tab per thing the audience
// screen can show. Same tab pattern as DeckModeTabs.
export default function NotesVotePanel(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('notes')
  const { Panel } = TABS.find(({ id }) => id === tab) ?? TABS[0]

  return (
    <div className="flex h-full w-full flex-col gap-1">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Notes and audience screen">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`side-tab-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              'rounded-md px-2 py-1 text-xs font-medium uppercase tracking-wide transition-colors',
              tab === id ? 'bg-white/15 text-text' : 'text-text-muted hover:bg-white/10'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1" role="tabpanel">
        <Panel />
      </div>
    </div>
  )
}
