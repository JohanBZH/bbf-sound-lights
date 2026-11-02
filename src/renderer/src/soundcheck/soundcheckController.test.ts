import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import {
  initSoundcheck,
  resetSoundcheckController,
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
    writeVote: vi.fn(() => Promise.resolve())
  }
  ;(globalThis as unknown as { window: unknown }).window = { api }
  useAppStore.setState({ soundcheck: initialSoundcheckState })
})

afterEach(() => {
  resetSoundcheckController()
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
})
