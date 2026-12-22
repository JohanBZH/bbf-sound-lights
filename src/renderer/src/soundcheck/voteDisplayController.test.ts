import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import type { TakeResult } from '../../../shared/types/soundcheck'
import {
  SCORE_REVEAL_DELAY_MS,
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
  it('shows Ready, Make some noise, each score, then the winner after 3 s', () => {
    store().newVote(2, NOW)
    expect(lastState()).toBeUndefined()

    store().takeStarted()
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 1 })

    store().takeFinished(result(-30), NOW)
    expect(lastState()).toEqual({ phase: 'score', takeNumber: 1, score: 50 })

    store().takeStarted()
    expect(lastState()).toEqual({ phase: 'recording', takeNumber: 2 })

    store().takeFinished(result(-20), NOW)
    expect(lastState()).toEqual({ phase: 'score', takeNumber: 2, score: 75 })

    vi.advanceTimersByTime(SCORE_REVEAL_DELAY_MS - 1)
    expect(lastState()).toEqual({ phase: 'score', takeNumber: 2, score: 75 })

    vi.advanceTimersByTime(1)
    expect(lastState()).toEqual({ phase: 'winner', takeNumber: 2, score: 75 })
  })

  it('shows a non-final score for 3 s, then returns to Ready', () => {
    store().newVote(2, NOW)
    recordTake(-30)
    expect(lastState()).toEqual({ phase: 'score', takeNumber: 1, score: 50 })

    vi.advanceTimersByTime(SCORE_REVEAL_DELAY_MS - 1)
    expect(lastState()).toEqual({ phase: 'score', takeNumber: 1, score: 50 })

    vi.advanceTimersByTime(1)
    expect(lastState()).toEqual({ phase: 'ready' })
  })

  it('goes back to Ready when a take is too short', () => {
    store().newVote(2, NOW)
    recordTake(null)
    expect(lastState()).toEqual({ phase: 'ready' })
  })

  it('resets to Ready on a new vote and cancels a pending winner reveal', () => {
    store().newVote(2, NOW)
    recordTake(-30)
    recordTake(-20)
    vi.advanceTimersByTime(1000)

    store().newVote(2, new Date('2026-10-19T20:05:00.000Z'))
    expect(lastState()).toEqual({ phase: 'ready' })

    vi.advanceTimersByTime(SCORE_REVEAL_DELAY_MS * 2)
    expect(lastState()).toEqual({ phase: 'ready' })
  })

  it('falls back to the existing winner if re-recording a complete vote fails', () => {
    store().newVote(2, NOW)
    recordTake(-30)
    recordTake(-20)
    vi.advanceTimersByTime(SCORE_REVEAL_DELAY_MS)
    store().selectTake(0)
    recordTake(null)
    expect(lastState()).toEqual({ phase: 'winner', takeNumber: 2, score: 75 })
  })

  it('sends the current state before opening the display window', async () => {
    await openVoteDisplay()
    expect(updateVoteDisplay).toHaveBeenCalledWith({ phase: 'ready' })
    expect(openVoteDisplayMock).toHaveBeenCalled()
    expect(updateVoteDisplay.mock.invocationCallOrder[0]).toBeLessThan(
      openVoteDisplayMock.mock.invocationCallOrder[0]
    )
  })
})
