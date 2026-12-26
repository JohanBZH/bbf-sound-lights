import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import type { TakeResult } from '../../../shared/types/soundcheck'
import {
  HEARD_DISPLAY_MS,
  initVoteDisplayController,
  openVoteDisplay,
  resetVoteDisplayController
} from './voteDisplayController'

const NOW = new Date('2026-10-19T20:00:00.000Z')
const USB = { id: 'usb-1', name: 'Nor-Tec', kind: 'usb' as const }

function result(maxDbfs: number | null): TakeResult {
  return { maxDbfs, durationMs: 4000, clipped: false, device: USB }
}

let updateVoteDisplay: ReturnType<typeof vi.fn>
let openVoteDisplayMock: ReturnType<typeof vi.fn>

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const lastState = (): unknown => updateVoteDisplay.mock.calls.at(-1)?.[0]

function recordTake(maxDbfs: number | null): void {
  store().takeStarted()
  store().takeFinished(result(maxDbfs), NOW)
}

beforeEach(() => {
  vi.useFakeTimers()
  updateVoteDisplay = vi.fn(() => Promise.resolve())
  openVoteDisplayMock = vi.fn(() => Promise.resolve())
  ;(globalThis as unknown as { window: unknown }).window = {
    api: { updateVoteDisplay, openVoteDisplay: openVoteDisplayMock }
  }
  useAppStore.setState({ soundcheck: initialSoundcheckState, micEnabled: false })
  store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -50, topDbfs: -10 } })
  initVoteDisplayController()
  updateVoteDisplay.mockClear()
})

afterEach(() => {
  resetVoteDisplayController()
  vi.useRealTimers()
})

describe('voteDisplayController', () => {
  // The scale is -50 to -10 dBFS: -30 fills half a bar, -20 three quarters.
  const pizzaHeard = [
    { label: 'Pizza', level: 0.5 },
    { label: 'Sushi', level: null }
  ]
  const bothHeard = [
    { label: 'Pizza', level: 0.5 },
    { label: 'Sushi', level: 0.75 }
  ]

  it('announces the options, listens for each, shows it as heard, then the choice after 3 s', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    expect(lastState()).toEqual({ phase: 'ready', labels: ['Pizza', 'Sushi'] })

    store().takeStarted()
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 1, label: 'Pizza' })

    store().takeFinished(result(-30), NOW)
    expect(lastState()).toEqual({ phase: 'heard', takeNumber: 1, bars: pizzaHeard })

    store().takeStarted()
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 2, label: 'Sushi' })

    store().takeFinished(result(-20), NOW)
    expect(lastState()).toEqual({ phase: 'heard', takeNumber: 2, bars: bothHeard })

    vi.advanceTimersByTime(HEARD_DISPLAY_MS - 1)
    expect(lastState()).toEqual({ phase: 'heard', takeNumber: 2, bars: bothHeard })

    vi.advanceTimersByTime(1)
    expect(lastState()).toEqual({ phase: 'choice', takeNumber: 2, bars: bothHeard })
  })

  // Under 1 dB apart, the measurement cannot tell two crowds apart (mic placement alone moves
  // it that much). The screen used to announce a winner anyway.
  it('says the choice is shared when the loudest options are too close to tell apart', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    recordTake(-20.4)
    recordTake(-20)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)

    expect(lastState()).toMatchObject({ phase: 'shared', takeNumbers: [1, 2] })
  })

  it('names as sharing the choice only the options that are within the margin', () => {
    store().newVote(3, NOW, ['Pizza', 'Sushi', 'Tacos'])
    recordTake(-20.5)
    recordTake(-35)
    recordTake(-20)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)

    expect(lastState()).toMatchObject({ phase: 'shared', takeNumbers: [1, 3] })
  })

  it('a clear choice among three options names that one', () => {
    store().newVote(3, NOW, ['Pizza', 'Sushi', 'Tacos'])
    recordTake(-30)
    recordTake(-18)
    recordTake(-30.2)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)

    expect(lastState()).toMatchObject({ phase: 'choice', takeNumber: 2 })
  })

  it('a crowd louder than the top of the scale fills its bar, and the others are drawn against it', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    recordTake(-30)
    recordTake(0)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)

    // -50 to 0 dBFS now: -30 is at 0.4 of the way.
    expect(lastState()).toEqual({
      phase: 'choice',
      takeNumber: 2,
      bars: [
        { label: 'Pizza', level: 0.4 },
        { label: 'Sushi', level: 1 }
      ]
    })
  })

  it('uses 1 and 2 as default labels', () => {
    store().newVote(2, NOW)
    expect(lastState()).toEqual({ phase: 'ready', labels: ['1', '2'] })
    store().takeStarted()
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 1, label: '1' })
  })

  it('updates the visible text when a label is edited while the screen is up', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    store().setVoteLabel(0, 'Tacos')
    expect(lastState()).toEqual({ phase: 'ready', labels: ['Tacos', 'Sushi'] })

    store().takeStarted()
    store().setVoteLabel(0, 'Ramen')
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 1, label: 'Ramen' })

    store().takeFinished(result(-30), NOW)
    store().setVoteLabel(0, 'Curry')
    expect(lastState()).toEqual({
      phase: 'heard',
      takeNumber: 1,
      bars: [
        { label: 'Curry', level: 0.5 },
        { label: 'Sushi', level: null }
      ]
    })
  })

  it('updates the names on the outcome when a label is edited after the vote', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    recordTake(-30)
    recordTake(-20)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)

    store().setVoteLabel(1, 'Maki')

    expect(lastState()).toEqual({
      phase: 'choice',
      takeNumber: 2,
      bars: [
        { label: 'Pizza', level: 0.5 },
        { label: 'Maki', level: 0.75 }
      ]
    })
  })

  it('shows an option as heard for 3 s, then returns to the announcement when others remain', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    recordTake(-30)
    expect(lastState()).toEqual({ phase: 'heard', takeNumber: 1, bars: pizzaHeard })

    vi.advanceTimersByTime(HEARD_DISPLAY_MS - 1)
    expect(lastState()).toEqual({ phase: 'heard', takeNumber: 1, bars: pizzaHeard })

    vi.advanceTimersByTime(1)
    expect(lastState()).toEqual({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
  })

  it('goes back to Ready when a take is too short', () => {
    store().newVote(2, NOW)
    recordTake(null)
    expect(lastState()).toEqual({ phase: 'ready', labels: ['1', '2'] })
  })

  it('resets to the announcement on a new vote and cancels a pending outcome', () => {
    store().newVote(2, NOW)
    recordTake(-30)
    recordTake(-20)
    vi.advanceTimersByTime(1000)

    store().newVote(2, new Date('2026-10-19T20:05:00.000Z'), ['Tea', 'Coffee'])
    expect(lastState()).toEqual({ phase: 'ready', labels: ['Tea', 'Coffee'] })

    vi.advanceTimersByTime(HEARD_DISPLAY_MS * 2)
    expect(lastState()).toEqual({ phase: 'ready', labels: ['Tea', 'Coffee'] })
  })

  it('falls back to the existing outcome if re-recording a complete vote fails', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    recordTake(-30)
    recordTake(-20)
    vi.advanceTimersByTime(HEARD_DISPLAY_MS)
    store().selectTake(0)
    recordTake(null)
    expect(lastState()).toEqual({ phase: 'choice', takeNumber: 2, bars: bothHeard })
  })

  it('sends the current state before opening the display window', async () => {
    await openVoteDisplay()
    expect(updateVoteDisplay).toHaveBeenCalledWith({ phase: 'ready', labels: [] })
    expect(openVoteDisplayMock).toHaveBeenCalled()
    expect(updateVoteDisplay.mock.invocationCallOrder[0]).toBeLessThan(
      openVoteDisplayMock.mock.invocationCallOrder[0]
    )
  })
})
