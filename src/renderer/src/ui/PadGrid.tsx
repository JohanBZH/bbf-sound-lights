import { useState } from 'react'
import { extraPadIdsForDeck, getPadChannel, type PadId } from '../../../shared/types/padId'
import { INITIAL_DECK_MODE, padIdsForDeckMode, type DeckMode } from '../../../shared/types/deckMode'
import type { PlaybackMode } from '../../../shared/types/playbackMode'
import { useAppStore } from '../store/appStore'
import { assignSampleToPad } from './assignSampleToPad'
import Knob from './Knob'
import { deckAccent } from '../lib/deckAccent'
import { cn } from '../lib/utils'
import { reportError } from '../lib/reportError'
import { trackName } from '../lib/trackName'
import { dragKinds, readAudioPathDrag } from '../lib/trackDrag'
import panelBg from '../assets/panel-bg.jpg'
import { Zap, ToggleLeft, Repeat } from 'lucide-react'
import './PadGrid.css'

// The hardware's bank-switch button doesn't emit a trackable MIDI signal (confirmed via real
// use), so switching pad banks from software is currently unusable -- the hardware always boots
// into (and stays in) the 'loop' DeckMode bank, whose 4 pads are the real, only working
// sample-holding pads today. Every deck is permanently locked to it below. The old multi-bank
// UI (DeckModeTabs, the mode-color mapping, the "still playing in a hidden bank" indicator) is
// kept commented out rather than deleted, for future hardware exploration:
//
//   import { DECK_MODES, DECK_MODE_BORDER_COLOR, DECK_MODE_COLOR, DECK_MODE_LABEL,
//            DECK_MODE_TEXT_COLOR } from '../../../shared/types/deckMode'
//   import DeckModeTabs from './DeckModeTabs'
//   const activeMode = useAppStore((state) => (deckNumber === 1 ? state.deck1Mode : state.deck2Mode))
//   const hiddenIndicators: (HiddenIndicator | null)[] = activePadIds.map((_, index) => {
//     for (const mode of DECK_MODES) {
//       if (mode === activeMode) continue
//       const hiddenPadId = padIdsForDeckMode(deckNumber, mode)[index]
//       if (hiddenPadId && pads[hiddenPadId].playing) return { mode }
//     }
//     return null
//   })
//   <h2 className={DECK_MODE_TEXT_COLOR[activeMode]}>Deck {deckNumber === 1 ? 'A' : 'B'}</h2>
//   <DeckModeTabs deckNumber={deckNumber} />
//   {hiddenIndicator ? <span className={cn('hidden-indicator-dot', DECK_MODE_COLOR[hiddenIndicator.mode])} ... /> : null}
const LOCKED_DECK_MODE: DeckMode = INITIAL_DECK_MODE

const PLAYBACK_MODE_ICONS: { value: PlaybackMode; Icon: typeof Zap; label: string }[] = [
  { value: 'one-shot-retrigger', Icon: Zap, label: 'One-shot / retrigger' },
  { value: 'toggle-play-stop', Icon: ToggleLeft, label: 'Toggle play/stop' },
  { value: 'loop', Icon: Repeat, label: 'Loop' }
]

interface PadProps {
  padId: PadId
  label: string
  borderColorClass: string
  className?: string
}

function Pad({ padId, label, borderColorClass, className }: PadProps): React.JSX.Element {
  const pad = useAppStore((state) => state.pads[padId])
  const renamePad = useAppStore((state) => state.renamePad)
  const setPlaybackMode = useAppStore((state) => state.setPlaybackMode)
  const setGainTrim = useAppStore((state) => state.setGainTrim)
  const [isEditing, setIsEditing] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [isDropTarget, setIsDropTarget] = useState(false)

  const channel = getPadChannel(padId)
  const accent = deckAccent(channel)
  const knobArcColor = channel === 1 ? 'var(--color-primary)' : 'var(--color-tertiary)'

  // A pad takes one audio file: dragged in from the OS, or a track dragged from a queue (see
  // lib/trackDrag.ts). Calling preventDefault() is what accepts a drag; anything else is left
  // alone, so the browser shows the "not allowed" cursor and never delivers the drop.
  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    const kinds = dragKinds(event.dataTransfer)
    if (!kinds.osFiles && !kinds.audioPath) return
    event.preventDefault()
    // A copy in both cases: the queue the track comes from keeps it.
    event.dataTransfer.dropEffect = 'copy'
    setIsDropTarget(true)
  }

  // dragleave also fires each time the pointer goes from the pad onto one of its own children
  // (the label, the knob): only leaving the pad altogether ends the hover.
  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    const goingTo = event.relatedTarget
    if (goingTo instanceof Node && event.currentTarget.contains(goingTo)) return
    setIsDropTarget(false)
  }

  // A file that is too long, or cannot be read or decoded, leaves the pad as it was (see
  // assignSampleToPad); the operator is told which file and why, instead of the drop silently
  // doing nothing.
  const assign = (filePath: string): Promise<void> =>
    assignSampleToPad(padId, filePath).catch((error: unknown) =>
      reportError(`Could not load "${trackName(filePath)}" on pad ${label}`, error)
    )

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setIsDropTarget(false)
    // A pad holds exactly one sample, so if multiple files are dropped at once (unlike a
    // playlist queue, which accepts a whole batch), only the first is used.
    const droppedFile = event.dataTransfer.files?.[0]
    if (droppedFile) {
      const filePath = window.api.getPathForFile(droppedFile)
      if (filePath) {
        void assign(filePath)
      }
      return
    }

    const filePath = readAudioPathDrag(event.dataTransfer)
    if (filePath) {
      void assign(filePath)
    }
  }

  const handleClick = async (): Promise<void> => {
    try {
      const [filePath] = await window.api.showOpenAudioFileDialog()
      if (filePath) {
        await assign(filePath)
      }
    } catch (error) {
      reportError('Could not open the file dialog', error)
    }
  }

  const startEditing = (event: React.MouseEvent): void => {
    // Right-click (not double-click): a double-click's first click already opens the file
    // picker (see handleClick), which would race an immediate second click.
    event.preventDefault()
    if (!pad.sampleName) {
      return
    }
    event.stopPropagation()
    setDraftName(pad.sampleName)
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
      className={cn('pad', borderColorClass, isDropTarget && 'pad-drop-target', className)}
      data-testid={`pad-${padId}`}
      data-drop-target={isDropTarget}
      onClick={() => void handleClick()}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="pad-header">
        <span className="pad-label">{label}</span>
        <div className="pad-modes" onClick={(event) => event.stopPropagation()}>
          {PLAYBACK_MODE_ICONS.map(({ value, Icon, label: modeLabel }) => (
            <button
              key={value}
              type="button"
              aria-label={modeLabel}
              aria-pressed={pad.playbackMode === value}
              data-testid={`pad-${padId}-mode-${value}`}
              className={cn(
                'pad-mode-button',
                pad.playbackMode === value ? accent.textClass : 'text-text-muted'
              )}
              onClick={() => setPlaybackMode(padId, value)}
            >
              <Icon size={14} />
            </button>
          ))}
        </div>
        <div onClick={(event) => event.stopPropagation()}>
          <Knob
            value={pad.gainTrim}
            onChange={(value) => setGainTrim(padId, value)}
            ariaLabel={`${label} gain trim`}
            className="gain-knob"
            size={20}
            style={{ '--knob-arc-color': knobArcColor } as React.CSSProperties}
          />
        </div>
      </div>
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
          {pad.sampleName ?? 'Empty'}
        </span>
      )}
    </div>
  )
}

const EXTRA_PAD_LABELS = ['-', '+', 'Sync']

interface DeckPadsGridProps {
  deckNumber: 1 | 2
  activePadIds: PadId[]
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
  activePadIds,
  borderColorClass
}: DeckPadsGridProps): React.JSX.Element {
  const [minusPadId, plusPadId, syncPadId] = extraPadIdsForDeck(deckNumber)
  const [pad1, pad2, pad3, pad4] = activePadIds

  const extraPad = (padId: PadId, label: string, className?: string): React.JSX.Element => (
    <Pad
      key={padId}
      padId={padId}
      label={label}
      borderColorClass={borderColorClass}
      className={className}
    />
  )

  const numberedPad = (padId: PadId, index: number): React.JSX.Element => (
    <Pad key={padId} padId={padId} label={String(index + 1)} borderColorClass={borderColorClass} />
  )

  return (
    <div className="pad-group flex-1">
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
}

function DeckPanel({ deckNumber }: DeckPanelProps): React.JSX.Element {
  const activePadIds = padIdsForDeckMode(deckNumber, LOCKED_DECK_MODE)
  const accent = deckAccent(deckNumber)

  return (
    <section className={cn('deck-panel', `deck-panel-${deckNumber}`, accent.borderClass)}>
      {/* Decorative only -- very low opacity so it never competes with pad-label readability,
          sits behind all real content via z-10 on the wrapper below. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-[0.06]"
        style={{ backgroundImage: `url(${panelBg})` }}
      />
      <div className="relative z-10 flex flex-col gap-3 p-3">
        <h2 className={accent.textClass}>Deck {deckNumber === 1 ? 'A' : 'B'} - Loop</h2>
        <div className="flex gap-2">
          <DeckPadsGrid
            deckNumber={deckNumber}
            activePadIds={activePadIds}
            borderColorClass={accent.borderClass}
          />
        </div>
      </div>
    </section>
  )
}

export default function PadGrid(): React.JSX.Element {
  return (
    <div className="pad-grid">
      <DeckPanel deckNumber={1} />
      <DeckPanel deckNumber={2} />
    </div>
  )
}
