import { useRef, useState } from 'react'
import './Knob.css'

interface KnobProps {
  value: number
  onChange: (value: number) => void
  ariaLabel: string
  className?: string
  size?: number
  style?: React.CSSProperties
}

// The knob sweeps 270° (from -135° to +135°, both measured clockwise from 12 o'clock, matching
// the CSS `rotate()`/conic-gradient `from` convention), leaving the bottom 90° open as the
// visual "gap" most hardware/software knobs use. Extracted from EQKnob so the same drag/keyboard
// physics can drive any 0..1 rotary control (EQ bands, per-pad gain trim, etc.) with each caller
// only supplying its own arc coloring/size via CSS.
const SWEEP_DEGREES = 270
const START_ANGLE = -135
const DRAG_SENSITIVITY_PX = 150 // vertical px dragged to sweep the full 0..1 range

function clampValue(value: number): number {
  return Number(Math.min(1, Math.max(0, value)).toFixed(2))
}

export default function Knob({
  value,
  onChange,
  ariaLabel,
  className,
  size,
  style
}: KnobProps): React.JSX.Element {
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
    <div
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      data-dragging={isDragging}
      className={['knob', className].filter(Boolean).join(' ')}
      style={
        {
          '--knob-fill': `${fillDegrees}deg`,
          ...(size ? { width: `${size}px`, height: `${size}px` } : {}),
          ...style
        } as React.CSSProperties
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div className="knob-indicator" style={{ transform: `rotate(${pointerAngle}deg)` }}>
        <span className="knob-pointer" />
      </div>
    </div>
  )
}
