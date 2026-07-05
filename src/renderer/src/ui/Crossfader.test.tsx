// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Crossfader from './Crossfader'

afterEach(cleanup)

describe('Crossfader', () => {
  it('renders at the given value', () => {
    render(<Crossfader value={0.5} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /crossfader/i })).toHaveAttribute(
      'aria-valuenow',
      '0.5'
    )
  })

  it('calls onChange with a lower value when the Left arrow is pressed', () => {
    const onChange = vi.fn()
    render(<Crossfader value={0.5} onChange={onChange} />)

    fireEvent.keyDown(screen.getByRole('slider', { name: /crossfader/i }), { key: 'ArrowLeft' })

    expect(onChange).toHaveBeenCalledWith(0.49)
  })

  it('calls onChange based on where the track is clicked', () => {
    const onChange = vi.fn()
    render(<Crossfader value={0.5} onChange={onChange} />)
    const track = screen.getByRole('slider', { name: /crossfader/i })
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 10,
      height: 10,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 0,
      toJSON: () => ''
    })

    fireEvent.pointerDown(track, { clientX: 10, pointerId: 1 })

    expect(onChange).toHaveBeenCalledWith(0.1)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<Crossfader value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
