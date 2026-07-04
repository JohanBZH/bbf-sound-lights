// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Crossfader from './Crossfader'

afterEach(cleanup)

describe('Crossfader', () => {
  it('renders at the given value', () => {
    render(<Crossfader value={0.5} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /crossfader/i })).toHaveValue('0.5')
  })

  it('calls onChange with the new value when dragged', () => {
    const onChange = vi.fn()
    render(<Crossfader value={0.5} onChange={onChange} />)

    fireEvent.change(screen.getByRole('slider', { name: /crossfader/i }), {
      target: { value: '0.1' }
    })

    expect(onChange).toHaveBeenCalledWith(0.1)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<Crossfader value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
