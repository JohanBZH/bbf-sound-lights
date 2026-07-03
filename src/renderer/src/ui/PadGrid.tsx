import { ALL_PAD_IDS, type PadId } from '../../../shared/types/padId'
import { useAppStore } from '../store/appStore'
import './PadGrid.css'

// AD-10: the LED has exactly 3 conditions (off/on/blinking). No sample-assignment or
// playback data exists yet (Stories 1.5/1.7), so every pad is always 'off' here -- swap
// this constant for a real per-pad computation once that data lands.
type LedState = 'off' | 'on' | 'blinking'
const CURRENT_LED_STATE: LedState = 'off'

function formatPadLabel(padId: PadId): string {
  const parts = padId.split('-')
  const words = parts.slice(1)
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

function Pad({ padId }: { padId: PadId }): React.JSX.Element {
  return (
    <div className="pad" data-testid={`pad-${padId}`}>
      <span className="pad-led" data-testid={`led-${padId}`} data-led-state={CURRENT_LED_STATE} />
      <span className="pad-label">{formatPadLabel(padId)}</span>
      <span className="pad-sample-name">Empty</span>
    </div>
  )
}

function PadGroup({ title, padIds }: { title: string; padIds: PadId[] }): React.JSX.Element {
  return (
    <div className="pad-group">
      <h3>{title}</h3>
      <div className="pad-group-grid">
        {padIds.map((padId) => (
          <Pad key={padId} padId={padId} />
        ))}
      </div>
    </div>
  )
}

const isSamplerPad = (id: PadId): boolean => id.includes('-sampler-')
const isLoopPad = (id: PadId): boolean => id.includes('-loop-') || id.includes('-reloop-')
const isHotcuePad = (id: PadId): boolean => id.includes('-hotcue-')
const isEffectPad = (id: PadId): boolean => id.includes('-effect-')

function DeckPanel({ deckNumber }: { deckNumber: 1 | 2 }): React.JSX.Element {
  const prefix = `deck${deckNumber}-`
  const deckPads = ALL_PAD_IDS.filter((id) => id.startsWith(prefix))

  return (
    <section className={`deck-panel deck-panel-${deckNumber}`}>
      <h2>Deck {deckNumber}</h2>
      <div className="pad-group-quadrant">
        <PadGroup title="Sampler" padIds={deckPads.filter(isSamplerPad)} />
        <PadGroup title="Loop" padIds={deckPads.filter(isLoopPad)} />
        <PadGroup title="Hotcue" padIds={deckPads.filter(isHotcuePad)} />
        <PadGroup title="Effect" padIds={deckPads.filter(isEffectPad)} />
      </div>
    </section>
  )
}

export default function PadGrid(): React.JSX.Element {
  // Subscribed reactively per AD-3 -- PadGrid re-renders on any pad state change even
  // though this story doesn't yet render anything different based on it (Story 1.7 will).
  useAppStore((state) => state.pads)

  return (
    <div className="pad-grid">
      <DeckPanel deckNumber={1} />
      <DeckPanel deckNumber={2} />
    </div>
  )
}
