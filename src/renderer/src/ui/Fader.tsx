import { useRef } from 'react'
import type { Channel } from '../../../shared/types/midiEvents'
import './Fader.css'

interface FaderProps {
  channel: Channel
  value: number
  onChange: (value: number) => void
}

function clampValue(value: number): number {
  return Number(Math.min(1, Math.max(0, value)).toFixed(2))
}

function valueFromPointer(clientY: number, track: HTMLDivElement): number {
  const rect = track.getBoundingClientRect()
  return clampValue(1 - (clientY - rect.top) / rect.height)
}

export default function Fader({ channel, value, onChange }: FaderProps): React.JSX.Element {
  const isDragging = useRef(false)

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    isDragging.current = true
    onChange(valueFromPointer(event.clientY, event.currentTarget))
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDragging.current) {
      return
    }
    onChange(valueFromPointer(event.clientY, event.currentTarget))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    isDragging.current = false
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 0.1 : 0.01
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault()
      onChange(clampValue(value + step))
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault()
      onChange(clampValue(value - step))
    }
  }

  return (
    <div className="flex h-full flex-col items-center gap-1 text-xs text-text-muted">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Channel ${channel} volume`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        className="fader-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        {/* Fixed blue-green-orange gradient never moves -- only the dark mask covering the
            unfilled portion above the current value shrinks/grows, like a VU-meter. */}
        <div className="fader-gradient" />
        <div className="fader-mask" style={{ height: `${(1 - value) * 100}%` }} />
        <div className="fader-thumb" style={{ bottom: `${value * 100}%` }} />
      </div>
      <span>{Math.round(value * 100)}%</span>
    </div>
  )
}
