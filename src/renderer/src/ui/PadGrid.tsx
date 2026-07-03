import { useState } from 'react'
import { ALL_PAD_IDS, type PadId } from '../../../shared/types/padId'
import { useAppStore } from '../store/appStore'
import { assignSampleToPad } from './assignSampleToPad'
import './PadGrid.css'

// AD-10: the LED has exactly 3 conditions (off/on/blinking). No playback data exists yet
// (Story 1.7), so every pad is always 'off' here -- swap this constant for a real
// per-pad computation once that data lands.
type LedState = 'off' | 'on' | 'blinking'
const CURRENT_LED_STATE: LedState = 'off'

function formatPadLabel(padId: PadId): string {
  const parts = padId.split('-')
  const words = parts.slice(1)
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

interface PadProps {
  padId: PadId
  selected: boolean
  onPadClick: (padId: PadId) => void
}

function Pad({ padId, selected, onPadClick }: PadProps): React.JSX.Element {
  const sampleName = useAppStore((state) => state.pads[padId].sampleName)
  const renamePad = useAppStore((state) => state.renamePad)
  const [isEditing, setIsEditing] = useState(false)
  const [draftName, setDraftName] = useState('')

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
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
      className="pad"
      data-testid={`pad-${padId}`}
      data-selected={selected}
      onClick={() => onPadClick(padId)}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <span className="pad-led" data-testid={`led-${padId}`} data-led-state={CURRENT_LED_STATE} />
      <span className="pad-label">{formatPadLabel(padId)}</span>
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
}

function PadGroup({ title, padIds, selectedPadId, onPadClick }: PadGroupProps): React.JSX.Element {
  return (
    <div className="pad-group">
      <h3>{title}</h3>
      <div className="pad-group-grid">
        {padIds.map((padId) => (
          <Pad
            key={padId}
            padId={padId}
            selected={padId === selectedPadId}
            onPadClick={onPadClick}
          />
        ))}
      </div>
    </div>
  )
}

const isSamplerPad = (id: PadId): boolean => id.includes('-sampler-')
const isLoopPad = (id: PadId): boolean => id.includes('-loop-') || id.includes('-reloop-')
const isHotcuePad = (id: PadId): boolean => id.includes('-hotcue-')
const isEffectPad = (id: PadId): boolean => id.includes('-effect-')

interface DeckPanelProps {
  deckNumber: 1 | 2
  selectedPadId: PadId | null
  onPadClick: (padId: PadId) => void
}

function DeckPanel({ deckNumber, selectedPadId, onPadClick }: DeckPanelProps): React.JSX.Element {
  const prefix = `deck${deckNumber}-`
  const deckPads = ALL_PAD_IDS.filter((id) => id.startsWith(prefix))
  const groupProps = { selectedPadId, onPadClick }

  return (
    <section className={`deck-panel deck-panel-${deckNumber}`}>
      <h2>Deck {deckNumber}</h2>
      <div className="pad-group-quadrant">
        <PadGroup title="Sampler" padIds={deckPads.filter(isSamplerPad)} {...groupProps} />
        <PadGroup title="Loop" padIds={deckPads.filter(isLoopPad)} {...groupProps} />
        <PadGroup title="Hotcue" padIds={deckPads.filter(isHotcuePad)} {...groupProps} />
        <PadGroup title="Effect" padIds={deckPads.filter(isEffectPad)} {...groupProps} />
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
