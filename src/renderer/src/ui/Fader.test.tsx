// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Fader from './Fader'

afterEach(cleanup)

describe('Fader', () => {
  it('renders at the given value', () => {
    render(<Fader channel={1} value={0.75} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 1/i })).toHaveValue('0.75')
  })

  it('renders channel 2 with its own label and value', () => {
    render(<Fader channel={2} value={0.3} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 2/i })).toHaveValue('0.3')
  })

  it('calls onChange with the new value when dragged', () => {
    const onChange = vi.fn()
    render(<Fader channel={1} value={0.5} onChange={onChange} />)

    fireEvent.change(screen.getByRole('slider', { name: /channel 1/i }), {
      target: { value: '0.9' }
    })

    expect(onChange).toHaveBeenCalledWith(0.9)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<Fader channel={1} value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
