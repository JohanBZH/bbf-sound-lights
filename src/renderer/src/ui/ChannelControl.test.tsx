// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ChannelControl from './ChannelControl'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

beforeEach(() => {
  useAppStore.setState((state) => ({
    mixer: {
      ...state.mixer,
      channel1: { volume: 0.4, eqHigh: 0.1, eqMid: 0.2, eqLow: 0.3 },
      channel2: { volume: 0.9, eqHigh: 0.6, eqMid: 0.7, eqLow: 0.8 }
    }
  }))
})

describe('ChannelControl', () => {
  it('renders EQ high/mid/low and the channel volume fader for the given channel', () => {
    render(<ChannelControl channel={1} />)

    expect(screen.getByRole('slider', { name: /channel 1.*high/i })).toHaveAttribute(
      'aria-valuenow',
      '0.1'
    )
    expect(screen.getByRole('slider', { name: /channel 1.*mid/i })).toHaveAttribute(
      'aria-valuenow',
      '0.2'
    )
    expect(screen.getByRole('slider', { name: /channel 1.*low/i })).toHaveAttribute(
      'aria-valuenow',
      '0.3'
    )
    expect(screen.getByRole('slider', { name: /channel 1 volume/i })).toHaveAttribute(
      'aria-valuenow',
      '0.4'
    )
  })

  it('renders channel 2 values independently of channel 1', () => {
    render(<ChannelControl channel={2} />)

    expect(screen.getByRole('slider', { name: /channel 2 volume/i })).toHaveAttribute(
      'aria-valuenow',
      '0.9'
    )
  })

  it('changing the high EQ knob updates only that channel/band in the store', () => {
    render(<ChannelControl channel={1} />)

    fireEvent.keyDown(screen.getByRole('slider', { name: /channel 1.*high/i }), {
      key: 'ArrowUp',
      shiftKey: true
    })

    expect(useAppStore.getState().mixer.channel1.eqHigh).toBeCloseTo(0.2)
    expect(useAppStore.getState().mixer.channel2.eqHigh).toBe(0.6)
  })

  it('changing the volume fader updates that channel volume in the store', () => {
    render(<ChannelControl channel={1} />)

    fireEvent.keyDown(screen.getByRole('slider', { name: /channel 1 volume/i }), {
      key: 'ArrowUp',
      shiftKey: true
    })

    expect(useAppStore.getState().mixer.channel1.volume).toBeCloseTo(0.5)
  })
})
