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
                'flex-1 rounded-md px-2 py-1.5 text-sm font-medium uppercase tracking-wide transition-colors',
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
    </div>
  )
}
