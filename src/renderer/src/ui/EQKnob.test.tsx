// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import EQKnob from './EQKnob'

afterEach(cleanup)

describe('EQKnob', () => {
  it('renders at the given value with an accessible label naming the channel and band', () => {
    render(<EQKnob channel={1} band="high" value={0.6} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 1.*high/i })).toHaveAttribute(
      'aria-valuenow',
      '0.6'
    )
  })

  it('renders a different channel/band independently', () => {
    render(<EQKnob channel={2} band="low" value={0.2} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 2.*low/i })).toHaveAttribute(
      'aria-valuenow',
      '0.2'
    )
  })

  it('calls onChange with a lower value when dragged down', () => {
    const onChange = vi.fn()
    render(<EQKnob channel={1} band="mid" value={0.5} onChange={onChange} />)
    const knob = screen.getByRole('slider', { name: /channel 1.*mid/i })

    fireEvent.pointerDown(knob, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(knob, { clientY: 130, pointerId: 1 })

    expect(onChange).toHaveBeenCalledWith(0.3)
  })

  it('calls onChange with a higher value when the Up arrow is pressed', () => {
    const onChange = vi.fn()
    render(<EQKnob channel={1} band="mid" value={0.5} onChange={onChange} />)

    fireEvent.keyDown(screen.getByRole('slider', { name: /channel 1.*mid/i }), {
      key: 'ArrowUp'
    })

    expect(onChange).toHaveBeenCalledWith(0.51)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<EQKnob channel={1} band="high" value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
