import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialAmbientState } from '../store/ambientSlice'
import { initialTargetState } from '../store/targetSlice'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import { audienceScreenOwner, resetAudienceScreen, showOnAudienceScreen } from './audienceScreen'
import {
  closeAudienceScreen,
  openAudienceScreenByDefault,
  screenToOpenOn
} from './audienceScreenSwitch'

const SCALE = { bottomDbfs: -50, topDbfs: -10 }
const NOW = new Date('2026-12-29T20:00:00Z')

let updateVoteDisplay: ReturnType<typeof vi.fn>
let openVoteDisplay: ReturnType<typeof vi.fn>
let closeVoteDisplay: ReturnType<typeof vi.fn>

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const lastScreen = (): { phase: string } => updateVoteDisplay.mock.calls.at(-1)?.[0]

function recordTake(): void {
  store().takeStarted()
  store().takeFinished({ maxDbfs: -20, durationMs: 3000, clipped: false, device: null }, NOW)
}

beforeEach(() => {
  updateVoteDisplay = vi.fn(() => Promise.resolve())
  openVoteDisplay = vi.fn(() => Promise.resolve())
  closeVoteDisplay = vi.fn(() => Promise.resolve())
  ;(globalThis as unknown as { window: unknown }).window = {
    api: { updateVoteDisplay, openVoteDisplay, closeVoteDisplay }
  }
  resetAudienceScreen()
  useAppStore.setState({
    ambient: initialAmbientState,
    target: initialTargetState,
    soundcheck: initialSoundcheckState,
    notices: []
  })
  store().setSoundcheckSettings({ device: 'usb', scale: SCALE })
})

describe('what the audience screen opens on', () => {
  it('is the ambiance when nothing is in progress', async () => {
    expect(screenToOpenOn()).toBe('ambient')

    await openAudienceScreenByDefault()

    expect(openVoteDisplay).toHaveBeenCalledTimes(1)
    expect(lastScreen()).toEqual({ phase: 'ambient', path: null, fit: 'cover' })
    expect(audienceScreenOwner()).toBe('ambient')
  })

  it('is the vote while it still has a take to record', async () => {
    store().newVote(2, NOW, ['Dragon', 'Licorne'])
    expect(screenToOpenOn()).toBe('vote')
    recordTake()
    expect(screenToOpenOn()).toBe('vote')

    await openAudienceScreenByDefault()

    expect(openVoteDisplay).toHaveBeenCalledTimes(1)
    expect(lastScreen().phase).not.toBe('ambient')
    expect(audienceScreenOwner()).toBe('vote')
  })

  it('is the ambiance again once every take of the vote is recorded', () => {
    store().newVote(2, NOW)
    recordTake()
    recordTake()
    expect(screenToOpenOn()).toBe('ambient')
  })

  it('is the vote while a take is re-recorded on a finished vote', () => {
    store().newVote(1, NOW)
    recordTake()
    store().selectTake(0)
    store().takeStarted()
    expect(screenToOpenOn()).toBe('vote')
  })

  it('is the target from Start to its result, and the ambiance after', async () => {
    store().targetStarted(SCALE)
    expect(screenToOpenOn()).toBe('target')
    store().targetCountdown(3)
    expect(screenToOpenOn()).toBe('target')
    store().targetRecording()
    expect(screenToOpenOn()).toBe('target')

    await openAudienceScreenByDefault()
    expect(audienceScreenOwner()).toBe('target')

    store().setFastLevel(-30)
    store().targetFinished()
    expect(screenToOpenOn()).toBe('ambient')
  })

  it('with both in progress, is the one that had the screen last', () => {
    store().newVote(2, NOW)
    store().targetStarted(SCALE)

    showOnAudienceScreen('vote', { phase: 'ready', labels: [] })
    expect(screenToOpenOn()).toBe('vote')

    showOnAudienceScreen('ambient', { phase: 'ambient', path: null, fit: 'cover' })
    expect(screenToOpenOn()).toBe('target')
  })

  it('an idle interaction that had the screen last does not keep it', () => {
    showOnAudienceScreen('target', { phase: 'ambient', path: null, fit: 'cover' })
    expect(screenToOpenOn()).toBe('ambient')
  })
})

describe('closing the audience screen', () => {
  it('asks the main process', async () => {
    await closeAudienceScreen()
    expect(closeVoteDisplay).toHaveBeenCalledTimes(1)
  })
})
