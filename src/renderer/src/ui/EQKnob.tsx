import type { Channel, EqBand } from '../../../shared/types/midiEvents'
import Knob from './Knob'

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
    <label className="flex flex-col items-center gap-0.5 text-xs text-text-muted">
      {BAND_LABEL[band]}
      <Knob
        value={value}
        onChange={onChange}
        ariaLabel={`Channel ${channel} ${BAND_LABEL[band]} EQ`}
        className="eq-knob"
      />
    </label>
  )
}
