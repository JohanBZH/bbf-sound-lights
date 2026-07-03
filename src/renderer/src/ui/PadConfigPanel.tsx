import type { PadId } from '../../../shared/types/padId'
import { getPadChannel } from '../../../shared/types/padId'
import type { PlaybackMode } from '../../../shared/types/playbackMode'
import { useAppStore } from '../store/appStore'
import './PadConfigPanel.css'

const PLAYBACK_MODES: { value: PlaybackMode; label: string }[] = [
  { value: 'one-shot-retrigger', label: 'One-shot / retrigger' },
  { value: 'toggle-play-stop', label: 'Toggle play/stop' },
  { value: 'loop', label: 'Loop' }
]

interface PadConfigPanelProps {
  padId: PadId | null
}

export default function PadConfigPanel({ padId }: PadConfigPanelProps): React.JSX.Element {
  const pad = useAppStore((state) => (padId ? state.pads[padId] : null))
  const setPlaybackMode = useAppStore((state) => state.setPlaybackMode)
  const setGainTrim = useAppStore((state) => state.setGainTrim)

  if (!padId || !pad) {
    return <div className="pad-config-panel pad-config-panel-empty">Select a pad to configure</div>
  }

  const channel = getPadChannel(padId)

  return (
    <div className="pad-config-panel">
      <p className="pad-config-channel">Channel {channel}</p>

      <fieldset className="pad-config-mode">
        <legend>Playback mode</legend>
        {PLAYBACK_MODES.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name="playback-mode"
              value={value}
              checked={pad.playbackMode === value}
              onChange={() => setPlaybackMode(padId, value)}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <label className="pad-config-gain">
        Gain trim
        <input
          type="range"
          aria-label="Gain trim"
          min={0}
          max={1}
          step={0.01}
          value={pad.gainTrim}
          onChange={(e) => setGainTrim(padId, Number(e.target.value))}
        />
        <span>{pad.gainTrim.toFixed(2)}</span>
      </label>
    </div>
  )
}
