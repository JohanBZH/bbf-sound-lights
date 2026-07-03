// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { act } from 'react'
import PadConfigPanel from './PadConfigPanel'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

beforeEach(() => {
  act(() => {
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck1-sampler-1': {
          pressed: false,
          filePath: '/music/kick.wav',
          sampleName: 'kick',
          playbackMode: 'one-shot-retrigger',
          gainTrim: 1,
          playing: false
        }
      }
    }))
  })
})

describe('PadConfigPanel', () => {
  it('shows a placeholder when no pad is selected', () => {
    render(<PadConfigPanel padId={null} />)

    expect(screen.getByText(/select a pad to configure/i)).toBeInTheDocument()
  })

  it('shows the read-only channel for a deck1 pad', () => {
    render(<PadConfigPanel padId="deck1-sampler-1" />)

    expect(screen.getByText(/channel 1/i)).toBeInTheDocument()
  })

  it('shows the read-only channel for a deck2 pad', () => {
    render(<PadConfigPanel padId="deck2-sampler-1" />)

    expect(screen.getByText(/channel 2/i)).toBeInTheDocument()
  })

  it('channel display has no editable control', () => {
    render(<PadConfigPanel padId="deck1-sampler-1" />)

    expect(screen.queryByRole('combobox', { name: /channel/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /channel/i })).not.toBeInTheDocument()
  })

  it('selecting a playback mode calls setPlaybackMode with the pad and mode', async () => {
    const user = userEvent.setup()
    render(<PadConfigPanel padId="deck1-sampler-1" />)

    await user.click(screen.getByRole('radio', { name: /loop/i }))

    expect(useAppStore.getState().pads['deck1-sampler-1'].playbackMode).toBe('loop')
  })

  it('preselects the radio matching the pad current playback mode', () => {
    act(() => {
      useAppStore.getState().setPlaybackMode('deck1-sampler-1', 'toggle-play-stop')
    })
    render(<PadConfigPanel padId="deck1-sampler-1" />)

    expect(screen.getByRole('radio', { name: /toggle.play.stop/i })).toBeChecked()
  })

  it('moving the gain trim slider calls setGainTrim', () => {
    render(<PadConfigPanel padId="deck1-sampler-1" />)

    const slider = screen.getByRole('slider', { name: /gain trim/i })
    fireEvent.change(slider, { target: { value: '0.25' } })

    expect(useAppStore.getState().pads['deck1-sampler-1'].gainTrim).toBe(0.25)
  })
})
