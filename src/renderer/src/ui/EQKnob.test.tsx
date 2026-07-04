// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import EQKnob from './EQKnob'

afterEach(cleanup)

describe('EQKnob', () => {
  it('renders at the given value with an accessible label naming the channel and band', () => {
    render(<EQKnob channel={1} band="high" value={0.6} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 1.*high/i })).toHaveValue('0.6')
  })

  it('renders a different channel/band independently', () => {
    render(<EQKnob channel={2} band="low" value={0.2} onChange={vi.fn()} />)

    expect(screen.getByRole('slider', { name: /channel 2.*low/i })).toHaveValue('0.2')
  })

  it('calls onChange with the new value when turned', () => {
    const onChange = vi.fn()
    render(<EQKnob channel={1} band="mid" value={0.5} onChange={onChange} />)

    fireEvent.change(screen.getByRole('slider', { name: /channel 1.*mid/i }), {
      target: { value: '0.8' }
    })

    expect(onChange).toHaveBeenCalledWith(0.8)
  })

  it('does not call onChange on mount', () => {
    const onChange = vi.fn()
    render(<EQKnob channel={1} band="high" value={0.5} onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
