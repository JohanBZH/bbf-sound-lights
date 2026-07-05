// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Fader from './Fader'

afterEach(cleanup)

describe('Fader', () => {
  it('renders at the given value', () => {
    render(<Fader channel={1} value={0.75} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 1/i })).toHaveAttribute(
      'aria-valuenow',
      '0.75'
    )
  })

  it('renders channel 2 with its own label and value', () => {
    render(<Fader channel={2} value={0.3} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 2/i })).toHaveAttribute(
      'aria-valuenow',
      '0.3'
    )
  })

  it('calls onChange with a higher value when the Up arrow is pressed', () => {
    const onChange = vi.fn()
    render(<Fader channel={1} value={0.5} onChange={onChange} />)

    fireEvent.keyDown(screen.getByRole('slider', { name: /channel 1/i }), { key: 'ArrowUp' })

    expect(onChange).toHaveBeenCalledWith(0.51)
  })

  it('calls onChange based on where the track is clicked', () => {
    const onChange = vi.fn()
    render(<Fader channel={1} value={0.5} onChange={onChange} />)
    const track = screen.getByRole('slider', { name: /channel 1/i })
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 100,
      height: 100,
      left: 0,
      right: 10,
      width: 10,
      x: 0,
      y: 0,
      toJSON: () => ''
    })

    fireEvent.pointerDown(track, { clientY: 20, pointerId: 1 })

    expect(onChange).toHaveBeenCalledWith(0.8)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<Fader channel={1} value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
