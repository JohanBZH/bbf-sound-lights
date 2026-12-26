import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import {
  initSoundcheck,
  resetSoundcheckController,
  saveSoundcheckSettings,
  startSelectedTake,
  stopRunningTake
} from './soundcheckController'
import type { LevelReport, MeterStatus, TakeResult, Vote } from '../../../shared/types/soundcheck'

const status: MeterStatus = {
  state: 'running',
  preferred: 'usb',
  activeDevice: { id: 'usb-1', name: 'Nor-Tec', kind: 'usb' },
  fallback: false,
  error: null
}

let levelListener: ((report: LevelReport) => void) | null
let takeResult: TakeResult
let api: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  levelListener = null
  takeResult = { maxDbfs: -21, durationMs: 4000, clipped: false, device: status.activeDevice }
  api = {
    getSoundcheckSettings: vi.fn(() =>
      Promise.resolve({ device: 'usb', scale: { bottomDbfs: -50, topDbfs: -10 } })
    ),
    getMeterStatus: vi.fn(() => Promise.resolve(status)),
    listVotes: vi.fn(() => Promise.resolve([] as Vote[])),
    onSoundcheckLevel: vi.fn((listener) => {
      levelListener = listener
      return () => {}
    }),
    onSoundcheckStatus: vi.fn(() => () => {}),
    startTake: vi.fn(() => Promise.resolve()),
    stopTake: vi.fn(() => Promise.resolve(takeResult)),
    writeVote: vi.fn(() => Promise.resolve()),
    setSoundcheckSettings: vi.fn((settings) => Promise.resolve(settings))
  }
  ;(globalThis as unknown as { window: unknown }).window = { api }
  useAppStore.setState({ soundcheck: initialSoundcheckState, notices: [] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  resetSoundcheckController()
  vi.restoreAllMocks()
})

describe('soundcheckController', () => {
  it('loads settings, status and votes, and forwards level pushes into the store', async () => {
    await initSoundcheck()
    expect(useAppStore.getState().soundcheck.status).toEqual(status)
    expect(useAppStore.getState().soundcheck.settings?.device).toBe('usb')

    levelListener!({
      windowDbfs: -30,
      takeActive: false,
      takeMaxDbfs: null,
      takeElapsedMs: 0,
      takeClipped: false,
      clippedRecently: false
    })
    expect(useAppStore.getState().soundcheck.level?.windowDbfs).toBe(-30)
  })

  it('records a take and writes the vote file right after it', async () => {
    await initSoundcheck()
    useAppStore.getState().newVote(2, new Date())

    await startSelectedTake()
    expect(api.startTake).toHaveBeenCalled()
    expect(useAppStore.getState().soundcheck.takeRecording).toBe(true)

    await stopRunningTake()
    const vote = useAppStore.getState().soundcheck.vote!
    expect(vote.takes[0]?.maxDbfs).toBe(-21)
    expect(api.writeVote).toHaveBeenCalledWith(vote)
  })

  it('writes nothing for a take that was too short', async () => {
    takeResult = { ...takeResult, maxDbfs: null }
    await initSoundcheck()
    useAppStore.getState().newVote(2, new Date())
    await startSelectedTake()
    await stopRunningTake()
    expect(api.writeVote).not.toHaveBeenCalled()
    expect(useAppStore.getState().soundcheck.notice).toEqual({ kind: 'too-short' })
  })

  it('surfaces a failed start and leaves recording off', async () => {
    api.startTake.mockImplementation(() =>
      Promise.reject(new Error('the level meter is not running'))
    )
    await initSoundcheck()
    useAppStore.getState().newVote(2, new Date())
    await startSelectedTake()
    expect(useAppStore.getState().soundcheck.takeRecording).toBe(false)
    expect(useAppStore.getState().soundcheck.notice).toEqual({
      kind: 'error',
      message: 'the level meter is not running'
    })
  })

  // Regression: the three startup calls were awaited with Promise.all, so one of them failing
  // threw away the other two answers. An unreadable votes folder left the meter with no
  // settings and no status, although both had loaded.
  it('still loads settings and status when the saved votes cannot be read', async () => {
    api.listVotes.mockImplementation(() => Promise.reject(new Error('EACCES: permission denied')))

    await expect(initSoundcheck()).resolves.toBeUndefined()

    expect(useAppStore.getState().soundcheck.settings?.device).toBe('usb')
    expect(useAppStore.getState().soundcheck.status).toEqual(status)
    expect(useAppStore.getState().notices).toHaveLength(1)
    expect(useAppStore.getState().notices[0].message).toBe(
      'Could not load the saved votes: EACCES: permission denied'
    )
  })

  it('still restores the votes when the settings cannot be read', async () => {
    api.getSoundcheckSettings.mockImplementation(() => Promise.reject(new Error('boom')))

    await initSoundcheck()

    expect(api.listVotes).toHaveBeenCalled()
    expect(useAppStore.getState().soundcheck.status).toEqual(status)
    expect(useAppStore.getState().notices[0].message).toBe(
      'Could not load the sound meter settings: boom'
    )
  })

  // Regression: a failed write of the vote file was reported as a failed take, on a take
  // that had been measured and stored correctly.
  it('keeps the take when its vote file cannot be written, and reports the disk problem as such', async () => {
    api.writeVote.mockImplementation(() => Promise.reject(new Error('ENOSPC: no space left')))
    await initSoundcheck()
    useAppStore.getState().newVote(2, new Date())
    await startSelectedTake()

    await stopRunningTake()

    const { soundcheck, notices } = useAppStore.getState()
    expect(soundcheck.takeRecording).toBe(false)
    expect(soundcheck.vote!.takes[0]?.maxDbfs).toBe(-21)
    expect(soundcheck.notice).toBeNull()
    expect(notices).toHaveLength(1)
    expect(notices[0].message).toContain('The vote is not saved to disk yet')
    expect(notices[0].message).toContain('ENOSPC')
  })

  it('surfaces a failed stop as a failed take and writes nothing', async () => {
    api.stopTake.mockImplementation(() => Promise.reject(new Error('the meter stopped')))
    await initSoundcheck()
    useAppStore.getState().newVote(2, new Date())
    await startSelectedTake()

    await stopRunningTake()

    expect(useAppStore.getState().soundcheck.takeRecording).toBe(false)
    expect(useAppStore.getState().soundcheck.notice).toEqual({
      kind: 'error',
      message: 'the meter stopped'
    })
    expect(api.writeVote).not.toHaveBeenCalled()
  })

  it('saveSoundcheckSettings stores what the main process saved', async () => {
    await saveSoundcheckSettings({ device: 'internal', scale: { bottomDbfs: -60, topDbfs: -5 } })

    expect(useAppStore.getState().soundcheck.settings).toEqual({
      device: 'internal',
      scale: { bottomDbfs: -60, topDbfs: -5 }
    })
  })

  it('saveSoundcheckSettings reports a failure and keeps the previous settings', async () => {
    await initSoundcheck()
    api.setSoundcheckSettings.mockImplementation(() => Promise.reject(new Error('EROFS')))

    await expect(
      saveSoundcheckSettings({ device: 'internal', scale: { bottomDbfs: -60, topDbfs: -5 } })
    ).resolves.toBeUndefined()

    expect(useAppStore.getState().soundcheck.settings?.device).toBe('usb')
    expect(useAppStore.getState().notices[0].message).toBe(
      'Could not save the sound meter settings: EROFS'
    )
  })
})
