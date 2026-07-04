import type { Channel, EqBand } from '../../../shared/types/midiEvents'

interface EQKnobProps {
  channel: Channel
  band: EqBand
  value: number
  onChange: (value: number) => void
}

const BAND_LABEL: Record<EqBand, string> = {
  high: 'High',
  mid: 'Mid',
  low: 'Low'
}

export default function EQKnob({ channel, band, value, onChange }: EQKnobProps): React.JSX.Element {
  return (
    <label className="flex flex-col items-center gap-1 text-xs text-text-muted">
      {BAND_LABEL[band]}
      <input
        type="range"
        aria-label={`Channel ${channel} ${BAND_LABEL[band]} EQ`}
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-16 accent-tertiary"
      />
    </label>
  )
}
