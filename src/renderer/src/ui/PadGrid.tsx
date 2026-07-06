import { useState } from 'react'
import { extraPadIdsForDeck, type PadId } from '../../../shared/types/padId'
import {
  DECK_MODES,
  DECK_MODE_BORDER_COLOR,
  DECK_MODE_COLOR,
  DECK_MODE_LABEL,
  DECK_MODE_TEXT_COLOR,
  padIdsForDeckMode,
  type DeckMode
} from '../../../shared/types/deckMode'
import { useAppStore } from '../store/appStore'
import { assignSampleToPad } from './assignSampleToPad'
import DeckModeTabs from './DeckModeTabs'
import PadConfigPanel from './PadConfigPanel'
import { cn } from '../lib/utils'
import panelBg from '../assets/panel-bg.jpg'
import './PadGrid.css'

// AD-10: the LED has exactly 3 conditions (off/on/blinking). No playback data exists yet
// (Story 1.7), so every pad is always 'off' here -- swap this constant for a real
// per-pad computation once that data lands.
type LedState = 'off' | 'on' | 'blinking'
const CURRENT_LED_STATE: LedState = 'off'

// The "still playing in a hidden tab" reminder for one grid position: purely additive/decorative,
// colored per the hidden mode it belongs to. Never affects the pad tile's own state rendering.
export interface HiddenIndicator {
  mode: DeckMode
}

interface PadProps {
  padId: PadId
  label: string
  selected: boolean
  onPadClick: (padId: PadId) => void
  hiddenIndicator?: HiddenIndicator | null
  borderColorClass: string
  className?: string
}

function Pad({
  padId,
  label,
  selected,
  onPadClick,
  hiddenIndicator,
  borderColorClass,
  className
}: PadProps): React.JSX.Element {
  const sampleName = useAppStore((state) => state.pads[padId].sampleName)
  const renamePad = useAppStore((state) => state.renamePad)
  const [isEditing, setIsEditing] = useState(false)
  const [draftName, setDraftName] = useState('')

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    // A pad holds exactly one sample, so if multiple files are dropped at once (unlike a
    // playlist queue, which accepts a whole batch), only the first is used.
    const droppedFile = event.dataTransfer.files?.[0]
    if (droppedFile) {
      const filePath = window.api.getPathForFile(droppedFile)
      if (filePath) {
        void assignSampleToPad(padId, filePath)
      }
      return
    }

    const filePath = event.dataTransfer.getData('text/plain')
    if (filePath) {
      void assignSampleToPad(padId, filePath)
    }
  }

  const startEditing = (event: React.MouseEvent): void => {
    // Right-click (not double-click): a double-click's first click already selects the pad,
    // which can resize/reflow the grid (e.g. opening PadConfigPanel) before the second click
    // lands, making double-click unreliable. A single right-click has no such race.
    event.preventDefault()
    if (!sampleName) {
      return
    }
    event.stopPropagation()
    setDraftName(sampleName)
    setIsEditing(true)
  }

  const commitEdit = (): void => {
    setIsEditing(false)
    if (draftName.trim()) {
      renamePad(padId, draftName.trim())
    }
  }

  const cancelEdit = (): void => {
    setIsEditing(false)
  }

  return (
    <div
      className={cn('pad', borderColorClass, className)}
      data-testid={`pad-${padId}`}
      data-selected={selected}
      onClick={() => onPadClick(padId)}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {hiddenIndicator ? (
        <span
          className={cn('hidden-indicator-dot', DECK_MODE_COLOR[hiddenIndicator.mode])}
          data-testid={`hidden-indicator-${padId}`}
        />
      ) : null}
      <span className="pad-led" data-testid={`led-${padId}`} data-led-state={CURRENT_LED_STATE} />
      <span className="pad-label">{label}</span>
      {isEditing ? (
        <input
          className="pad-sample-name-input"
          value={draftName}
          autoFocus
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraftName(event.target.value)}
          onBlur={commitEdit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commitEdit()
            } else if (event.key === 'Escape') {
              cancelEdit()
            }
          }}
        />
      ) : (
        <span className="pad-sample-name" onContextMenu={startEditing}>
          {sampleName ?? 'Empty'}
        </span>
      )}
    </div>
  )
}

const EXTRA_PAD_LABELS = ['-', '+', 'Sync']

interface DeckPadsGridProps {
  deckNumber: 1 | 2
  title: string
  activePadIds: PadId[]
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
  hiddenIndicators: (HiddenIndicator | null)[]
  borderColorClass: string
}

// One unified 4-column grid combining the 3 always-visible extra pads (-, +, Sync) with the
// 4 numbered mode pads, so every cell genuinely divides the deck's width into quarters --
// previously these were two separate flex containers side by side, which only sized to their
// own content and left the row far short of the deck's full width. Sync spans 2 columns (the
// same width as - and + combined) and, left to grid auto-placement, lands at the start of row
// 2 for deck A (after 4 single-column cells fill row 1) or the end of row 2 for deck B.
function DeckPadsGrid({
  deckNumber,
  title,
  activePadIds,
  selectedPadId,
  onPadClick,
  hiddenIndicators,
  borderColorClass
}: DeckPadsGridProps): React.JSX.Element {
  const [minusPadId, plusPadId, syncPadId] = extraPadIdsForDeck(deckNumber)
  const [pad1, pad2, pad3, pad4] = activePadIds

  const extraPad = (padId: PadId, label: string, className?: string): React.JSX.Element => (
    <Pad
      key={padId}
      padId={padId}
      label={label}
      selected={padId === selectedPadId}
      onPadClick={onPadClick}
      borderColorClass={borderColorClass}
      className={className}
    />
  )

  const numberedPad = (padId: PadId, index: number): React.JSX.Element => (
    <Pad
      key={padId}
      padId={padId}
      label={String(index + 1)}
      selected={padId === selectedPadId}
      onPadClick={onPadClick}
      hiddenIndicator={hiddenIndicators[index] ?? null}
      borderColorClass={borderColorClass}
    />
  )

  return (
    <div className="pad-group flex-1">
      <h3>{title}</h3>
      <div className="deck-pads-grid">
        {deckNumber === 1 ? (
          <>
            {extraPad(minusPadId, EXTRA_PAD_LABELS[0])}
            {extraPad(plusPadId, EXTRA_PAD_LABELS[1])}
            {numberedPad(pad1, 0)}
            {numberedPad(pad2, 1)}
            {extraPad(syncPadId, EXTRA_PAD_LABELS[2], 'col-span-2')}
            {numberedPad(pad3, 2)}
            {numberedPad(pad4, 3)}
          </>
        ) : (
          <>
            {numberedPad(pad1, 0)}
            {numberedPad(pad2, 1)}
            {extraPad(minusPadId, EXTRA_PAD_LABELS[0])}
            {extraPad(plusPadId, EXTRA_PAD_LABELS[1])}
            {numberedPad(pad3, 2)}
            {numberedPad(pad4, 3)}
            {extraPad(syncPadId, EXTRA_PAD_LABELS[2], 'col-span-2')}
          </>
        )}
      </div>
    </div>
  )
}

interface DeckPanelProps {
  deckNumber: 1 | 2
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
}

function DeckPanel({ deckNumber, selectedPadId, onPadClick }: DeckPanelProps): React.JSX.Element {
  const activeMode = useAppStore((state) => (deckNumber === 1 ? state.deck1Mode : state.deck2Mode))
  const pads = useAppStore((state) => state.pads)

  const activePadIds = padIdsForDeckMode(deckNumber, activeMode)
  const hiddenIndicators: (HiddenIndicator | null)[] = activePadIds.map((_, index) => {
    for (const mode of DECK_MODES) {
      if (mode === activeMode) continue
      const hiddenPadId = padIdsForDeckMode(deckNumber, mode)[index]
      if (hiddenPadId && pads[hiddenPadId].playing) {
        return { mode }
      }
    }
    return null
  })

  const borderColorClass = DECK_MODE_BORDER_COLOR[activeMode]
  // Pad config (channel/playback mode/gain trim) shows inline in this deck's own row, next to
  // its extra pads -- only when the currently-selected pad actually belongs to this deck, so
  // it never shows for the other deck's selection. The other pads share whatever width is
  // left via flex, so they visibly shrink/grow as this column appears/disappears.
  const showConfig = selectedPadId !== null && selectedPadId.startsWith(`deck${deckNumber}-`)

  return (
    <section className={cn('deck-panel', `deck-panel-${deckNumber}`, borderColorClass)}>
      {/* Decorative only -- very low opacity so it never competes with pad-label readability,
          sits behind all real content via z-10 on the wrapper below. The active mode is already
          conveyed by the border/text colors above, so the panel background itself stays a
          plain, fixed color (see .deck-panel in PadGrid.css) rather than tinted per mode. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-[0.06]"
        style={{ backgroundImage: `url(${panelBg})` }}
      />
      <div className="relative z-10 flex flex-col gap-3 p-3">
        <h2 className={DECK_MODE_TEXT_COLOR[activeMode]}>Deck {deckNumber === 1 ? 'A' : 'B'}</h2>
        <DeckModeTabs deckNumber={deckNumber} />
        <div className="flex gap-2">
          {deckNumber === 1 && showConfig && (
            <div className="w-44 shrink-0">
              <PadConfigPanel padId={selectedPadId} />
            </div>
          )}
          <DeckPadsGrid
            deckNumber={deckNumber}
            title={DECK_MODE_LABEL[activeMode]}
            activePadIds={activePadIds}
            selectedPadId={selectedPadId}
            onPadClick={onPadClick}
            hiddenIndicators={hiddenIndicators}
            borderColorClass={borderColorClass}
          />
          {deckNumber === 2 && showConfig && (
            <div className="w-44 shrink-0">
              <PadConfigPanel padId={selectedPadId} />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export interface PadGridProps {
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
}

export default function PadGrid({ selectedPadId, onPadClick }: PadGridProps): React.JSX.Element {
  return (
    <div className="pad-grid">
      <DeckPanel deckNumber={1} selectedPadId={selectedPadId} onPadClick={onPadClick} />
      <DeckPanel deckNumber={2} selectedPadId={selectedPadId} onPadClick={onPadClick} />
    </div>
  )
}
