interface CrossfaderProps {
  value: number
  onChange: (value: number) => void
}

export default function Crossfader({ value, onChange }: CrossfaderProps): React.JSX.Element {
  return (
    <label className="flex flex-col items-center gap-1 text-xs text-text-muted">
      Crossfader
      <input
        type="range"
        aria-label="Crossfader"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-40 accent-secondary"
      />
      <span className="flex w-40 justify-between">
        <span>1</span>
        <span>2</span>
      </span>
    </label>
  )
}
