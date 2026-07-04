import type { Channel } from '../../../shared/types/midiEvents'

interface FaderProps {
  channel: Channel
  value: number
  onChange: (value: number) => void
}

export default function Fader({ channel, value, onChange }: FaderProps): React.JSX.Element {
  return (
    <label className="flex flex-col items-center gap-1 text-xs text-text-muted">
      Channel {channel}
      <input
        type="range"
        aria-label={`Channel ${channel} volume`}
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-32 w-2 -rotate-180 appearance-none rounded-full bg-white/15 accent-primary [writing-mode:vertical-lr]"
      />
      <span>{Math.round(value * 100)}%</span>
    </label>
  )
}
