import { DECK_MODES, DECK_MODE_COLOR, DECK_MODE_LABEL } from '../../../shared/types/deckMode'
import { useAppStore } from '../store/appStore'
import { cn } from '../lib/utils'

interface DeckModeTabsProps {
  deckNumber: 1 | 2
}

export default function DeckModeTabs({ deckNumber }: DeckModeTabsProps): React.JSX.Element {
  const activeMode = useAppStore((state) => (deckNumber === 1 ? state.deck1Mode : state.deck2Mode))
  const setDeckMode = useAppStore((state) => state.setDeckMode)

  return (
    <div className="flex flex-col gap-0.5">
      <div
        className="flex gap-1"
        role="tablist"
        aria-label={`Deck ${deckNumber === 1 ? 'A' : 'B'} mode`}
      >
        {DECK_MODES.map((mode) => {
          const selected = mode === activeMode
          return (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`deck-${deckNumber}-mode-tab-${mode}`}
              onClick={() => setDeckMode(deckNumber, mode)}
              className={cn(
                'flex-1 rounded-md px-2 py-1 text-xs font-medium uppercase tracking-wide transition-colors',
                selected
                  ? `${DECK_MODE_COLOR[mode]} text-white`
                  : 'bg-white/10 text-text-muted hover:bg-white/15'
              )}
            >
              {DECK_MODE_LABEL[mode]}
            </button>
          )
        })}
      </div>
      {/* This tab display (and its Vinyl/wheel hardware shortcuts) is a software-only view --
          it has no effect on which pad bank is actually loaded on the controller itself. Only
          the hardware's own Mode/Vinyl buttons change what a physical pad press really
          triggers; a mismatch here means the two are just showing/pointing at different
          things, not a bug. */}
      <p
        className="text-[10px] text-text-muted"
        title="This tab is a software-only view. The controller's own Mode button decides which pad bank a physical press actually triggers, independent of what's shown here."
      >
        Software view only -- hardware bank set by the controller&apos;s own Mode button
      </p>
    </div>
  )
}
