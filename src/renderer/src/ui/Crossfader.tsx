import { useRef } from 'react'
import './Crossfader.css'

interface CrossfaderProps {
  value: number
  onChange: (value: number) => void
}

function clampValue(value: number): number {
  return Number(Math.min(1, Math.max(0, value)).toFixed(2))
}

function valueFromPointer(clientX: number, track: HTMLDivElement): number {
  const rect = track.getBoundingClientRect()
  return clampValue((clientX - rect.left) / rect.width)
}

export default function Crossfader({ value, onChange }: CrossfaderProps): React.JSX.Element {
  const isDragging = useRef(false)

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    isDragging.current = true
    onChange(valueFromPointer(event.clientX, event.currentTarget))
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDragging.current) {
      return
    }
    onChange(valueFromPointer(event.clientX, event.currentTarget))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    isDragging.current = false
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 0.1 : 0.01
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault()
      onChange(clampValue(value + step))
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault()
      onChange(clampValue(value - step))
    }
  }

  return (
    <div className="flex w-full items-center gap-2 px-4 text-xs text-text-muted">
      <span className="text-primary">A</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Crossfader"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        className="crossfader-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        {/* Fixed orange (A) -> purple (B) gradient never moves -- this is a balance/position
            control, not a level meter, so unlike Fader there's no reveal mask: the whole
            gradient stays visible and only the thumb marks the current position. */}
        <div className="crossfader-thumb" style={{ left: `${value * 100}%` }} />
      </div>
      <span className="text-tertiary">B</span>
    </div>
  )
}
