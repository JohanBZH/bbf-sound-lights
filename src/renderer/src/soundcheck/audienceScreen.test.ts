import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  audienceScreenOwner,
  openAudienceScreen,
  resetAudienceScreen,
  showOnAudienceScreen
} from './audienceScreen'
import type { AudienceDisplayState } from '../../../shared/types/audience'

const VOTE: AudienceDisplayState = { phase: 'ready', labels: ['Pizza', 'Sushi'] }
const TARGET: AudienceDisplayState = {
  phase: 'target-ready',
  gauge: { level: null, low: 0.4, high: 0.6, inside: false, heat: 0 }
}

let updateVoteDisplay: ReturnType<typeof vi.fn>
let openVoteDisplay: ReturnType<typeof vi.fn>

beforeEach(() => {
  updateVoteDisplay = vi.fn(() => Promise.resolve())
  openVoteDisplay = vi.fn(() => Promise.resolve())
  ;(globalThis as unknown as { window: unknown }).window = {
    api: { updateVoteDisplay, openVoteDisplay }
  }
  resetAudienceScreen()
})

describe('audienceScreen', () => {
  it('starts with the vote, on the screen the window opens with', () => {
    expect(audienceScreenOwner()).toBe('vote')
    showOnAudienceScreen('vote', { phase: 'ready', labels: [] })
    expect(updateVoteDisplay).not.toHaveBeenCalled()
  })

  it('sends a screen once, however many times it is shown', () => {
    showOnAudienceScreen('vote', VOTE)
    showOnAudienceScreen('vote', { phase: 'ready', labels: ['Pizza', 'Sushi'] })
    expect(updateVoteDisplay).toHaveBeenCalledTimes(1)
    expect(updateVoteDisplay).toHaveBeenCalledWith(VOTE)
  })

  it('gives the screen to the last one that showed something', () => {
    showOnAudienceScreen('target', TARGET)
    expect(audienceScreenOwner()).toBe('target')
    showOnAudienceScreen('vote', VOTE)
    expect(audienceScreenOwner()).toBe('vote')
  })

  it('sends a screen again when the other one had taken its place', () => {
    showOnAudienceScreen('vote', VOTE)
    showOnAudienceScreen('target', TARGET)
    showOnAudienceScreen('vote', VOTE)
    expect(updateVoteDisplay.mock.calls.map(([state]) => state)).toEqual([VOTE, TARGET, VOTE])
  })

  it('opens the window after giving it its screen, and takes the screen', async () => {
    const order: string[] = []
    updateVoteDisplay.mockImplementation(() => {
      order.push('update')
      return Promise.resolve()
    })
    openVoteDisplay.mockImplementation(() => {
      order.push('open')
      return Promise.resolve()
    })
    await openAudienceScreen('target', TARGET)
    expect(order).toEqual(['update', 'open'])
    expect(audienceScreenOwner()).toBe('target')
    // It is what is displayed now: showing it again sends nothing.
    showOnAudienceScreen('target', TARGET)
    expect(updateVoteDisplay).toHaveBeenCalledTimes(1)
  })

  it('does not fail when the window is gone', async () => {
    updateVoteDisplay.mockImplementation(() => Promise.reject(new Error('window closed')))
    expect(() => showOnAudienceScreen('vote', VOTE)).not.toThrow()
    await Promise.resolve()
  })
})
