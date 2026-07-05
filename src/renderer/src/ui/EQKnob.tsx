import { useRef, useState } from 'react'
import type { Channel, EqBand } from '../../../shared/types/midiEvents'
import './EQKnob.css'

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

// The knob sweeps 270° (from -135° to +135°, both measured clockwise from 12 o'clock, matching
// the CSS `rotate()`/conic-gradient `from` convention), leaving the bottom 90° open as the
// visual "gap" most hardware/software EQ knobs use.
const SWEEP_DEGREES = 270
const START_ANGLE = -135
const DRAG_SENSITIVITY_PX = 150 // vertical px dragged to sweep the full 0..1 range

function clampValue(value: number): number {
  return Number(Math.min(1, Math.max(0, value)).toFixed(2))
}

export default function EQKnob({ channel, band, value, onChange }: EQKnobProps): React.JSX.Element {
  const [isDragging, setIsDragging] = useState(false)
  const dragStart = useRef<{ y: number; value: number } | null>(null)

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragStart.current = { y: event.clientY, value }
    setIsDragging(true)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragStart.current) {
      return
    }
    const delta = (dragStart.current.y - event.clientY) / DRAG_SENSITIVITY_PX
    onChange(clampValue(dragStart.current.value + delta))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    dragStart.current = null
    setIsDragging(false)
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

  const fillDegrees = value * SWEEP_DEGREES
  const pointerAngle = START_ANGLE + fillDegrees

  return (
    <label className="flex flex-col items-center gap-0.5 text-xs text-text-muted">
      {BAND_LABEL[band]}
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Channel ${channel} ${BAND_LABEL[band]} EQ`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        data-dragging={isDragging}
        className="eq-knob"
        style={{ '--eq-knob-fill': `${fillDegrees}deg` } as React.CSSProperties}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <div className="eq-knob-indicator" style={{ transform: `rotate(${pointerAngle}deg)` }}>
          <span className="eq-knob-pointer" />
        </div>
      </div>
    </label>
  )
}
