import { useState } from 'react'
import { extraPadIdsForDeck, type PadId } from '../../../shared/types/padId'
import {
  DECK_MODES,
  DECK_MODE_BORDER_COLOR,
  DECK_MODE_COLOR,
  DECK_MODE_CSS_VARIABLE,
  DECK_MODE_LABEL,
  DECK_MODE_TEXT_COLOR,
  padIdsForDeckMode,
  type DeckMode
} from '../../../shared/types/deckMode'
import { useAppStore } from '../store/appStore'
import { assignSampleToPad } from './assignSampleToPad'
import DeckModeTabs from './DeckModeTabs'
import { cn } from '../lib/utils'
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
}

function Pad({
  padId,
  label,
  selected,
  onPadClick,
  hiddenIndicator,
  borderColorClass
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
      className={cn('pad', borderColorClass)}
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
        <span className="pad-sample-name" onDoubleClick={startEditing}>
          {sampleName ?? 'Empty'}
        </span>
      )}
    </div>
  )
}

interface PadGroupProps {
  title: string
  padIds: PadId[]
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
  hiddenIndicators: (HiddenIndicator | null)[]
  borderColorClass: string
}

function PadGroup({
  title,
  padIds,
  selectedPadId,
  onPadClick,
  hiddenIndicators,
  borderColorClass
}: PadGroupProps): React.JSX.Element {
  return (
    <div className="pad-group">
      <h3>{title}</h3>
      <div className="pad-group-grid">
        {padIds.map((padId, index) => (
          <Pad
            key={padId}
            padId={padId}
            label={String(index + 1)}
            selected={padId === selectedPadId}
            onPadClick={onPadClick}
            hiddenIndicator={hiddenIndicators[index] ?? null}
            borderColorClass={borderColorClass}
          />
        ))}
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

  return (
    <section
      className={cn('deck-panel', `deck-panel-${deckNumber}`, borderColorClass)}
      style={{
        // A very light tint of the active mode's color mixed into the panel's normal dark
        // background -- not a Tailwind utility, since Tailwind has no "mix these two theme
        // colors" utility; this keeps the panel's usual card backdrop while still making the
        // active mode unmistakable at a glance.
        backgroundColor: `color-mix(in oklab, var(${DECK_MODE_CSS_VARIABLE[activeMode]}) 12%, var(--color-background-soft))`
      }}
    >
      <h2 className={DECK_MODE_TEXT_COLOR[activeMode]}>Deck {deckNumber === 1 ? 'A' : 'B'}</h2>
      <DeckModeTabs deckNumber={deckNumber} />
      <div className="flex gap-2">
        {deckNumber === 1 && (
          <ExtraPadsColumn
            deckNumber={deckNumber}
            selectedPadId={selectedPadId}
            onPadClick={onPadClick}
            borderColorClass={borderColorClass}
          />
        )}
        <PadGroup
          title={DECK_MODE_LABEL[activeMode]}
          padIds={activePadIds}
          selectedPadId={selectedPadId}
          onPadClick={onPadClick}
          hiddenIndicators={hiddenIndicators}
          borderColorClass={borderColorClass}
        />
        {deckNumber === 2 && (
          <ExtraPadsColumn
            deckNumber={deckNumber}
            selectedPadId={selectedPadId}
            onPadClick={onPadClick}
            borderColorClass={borderColorClass}
          />
        )}
      </div>
    </section>
  )
}

const EXTRA_PAD_LABELS = ['-', '+', 'Sync']

interface ExtraPadsColumnProps {
  deckNumber: 1 | 2
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
  borderColorClass: string
}

// 3 extra sample pads per deck (labeled -, +, Sync) that stay visible/triggerable no matter
// which mode tab is active -- unlike the 4 numbered pads, they're not filtered by
// padIdsForDeckMode. Laid out as a 2-row block (- and + side by side, Sync spanning below) so
// it lines up with the 2-row 1-4 grid it sits beside -- left of it for deck A, right for deck B.
function ExtraPadsColumn({
  deckNumber,
  selectedPadId,
  onPadClick,
  borderColorClass
}: ExtraPadsColumnProps): React.JSX.Element {
  const [minusPadId, plusPadId, syncPadId] = extraPadIdsForDeck(deckNumber)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-1 gap-2">
        <Pad
          padId={minusPadId}
          label={EXTRA_PAD_LABELS[0]}
          selected={minusPadId === selectedPadId}
          onPadClick={onPadClick}
          borderColorClass={borderColorClass}
        />
        <Pad
          padId={plusPadId}
          label={EXTRA_PAD_LABELS[1]}
          selected={plusPadId === selectedPadId}
          onPadClick={onPadClick}
          borderColorClass={borderColorClass}
        />
      </div>
      <Pad
        padId={syncPadId}
        label={EXTRA_PAD_LABELS[2]}
        selected={syncPadId === selectedPadId}
        onPadClick={onPadClick}
        borderColorClass={borderColorClass}
      />
    </div>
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
