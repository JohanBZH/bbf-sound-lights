import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import { initialTargetState, type TargetState } from '../store/targetSlice'
import type { MeterStatus } from '../../../shared/types/soundcheck'
import { DEFAULT_TARGET_SETTINGS, type TargetSettings } from '../../../shared/types/target'
import { isMicAudible } from '../audio/micInput'
import {
  initTarget,
  openTargetDisplay,
  resetTargetController,
  saveTargetSettings,
  startTargetRun,
  stopTargetRun
} from './targetController'
import { initVoteDisplayController, resetVoteDisplayController } from './voteDisplayController'

// The mic module builds audio nodes when it starts; only its rule (isMicAudible) is used here.
vi.mock('../audio/audioContext', () => ({ getAudioContext: vi.fn() }))
vi.mock('../audio/audioEngine', () => ({ getChannelVolumeInput: vi.fn() }))

const NOW = new Date('2026-10-19T20:00:00.000Z')
// 40 dB wide: -30 dBFS is 50 points.
const SCALE = { bottomDbfs: -50, topDbfs: -10 }
// The band is 40 to 60 points (-34 to -26 dBFS): 0.4 to 0.6 along the gauge.
const SETTINGS: TargetSettings = {
  centre: 50,
  width: 20,
  practiceSeconds: 5,
  recordingSeconds: 10,
  passPercent: 60
}
const INSIDE = -30
const OUTSIDE = -42
const BAND = { low: 0.4, high: 0.6 }

const RUNNING: MeterStatus = {
  state: 'running',
  preferred: 'usb',
  activeDevice: { id: 'usb-1', name: 'Nor-Tec', kind: 'usb' },
  fallback: false,
  error: null
}

let updateVoteDisplay: ReturnType<typeof vi.fn>
let openVoteDisplay: ReturnType<typeof vi.fn>
let getTargetSettings: ReturnType<typeof vi.fn>
let setTargetSettings: ReturnType<typeof vi.fn>
let sendFastLevel: (dbfs: number | null) => void
let unsubscribed: boolean

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const target = (): TargetState => store().target
const lastScreen = (): unknown => updateVoteDisplay.mock.calls.at(-1)?.[0]
const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  unsubscribed = false
  updateVoteDisplay = vi.fn(() => Promise.resolve())
  openVoteDisplay = vi.fn(() => Promise.resolve())
  getTargetSettings = vi.fn(() => Promise.resolve(SETTINGS))
  setTargetSettings = vi.fn((settings: TargetSettings) => Promise.resolve(settings))
  ;(globalThis as unknown as { window: unknown }).window = {
    api: {
      updateVoteDisplay,
      openVoteDisplay,
      getTargetSettings,
      setTargetSettings,
      onSoundcheckFastLevel: (listener: (dbfs: number | null) => void) => {
        sendFastLevel = listener
        return () => {
          unsubscribed = true
        }
      }
    }
  }
  useAppStore.setState({
    soundcheck: initialSoundcheckState,
    target: initialTargetState,
    micEnabled: false,
    notices: []
  })
  store().setSoundcheckSettings({ device: 'usb', scale: SCALE })
  store().setMeterStatus(RUNNING)
  await initTarget()
})

afterEach(() => {
  resetTargetController()
  resetVoteDisplayController()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('starting up', () => {
  it('loads the saved settings', () => {
    expect(target().settings).toEqual(SETTINGS)
  })

  it('keeps the defaults and tells the operator when the settings cannot be read', async () => {
    resetTargetController()
    useAppStore.setState({ target: initialTargetState })
    getTargetSettings.mockImplementation(() => Promise.reject(new Error('disk on fire')))
    await initTarget()
    expect(target().settings).toEqual(DEFAULT_TARGET_SETTINGS)
    expect(store().notices.at(-1)?.message).toBe('Could not load the target settings: disk on fire')
  })

  it('subscribes once, and lets go when reset', async () => {
    const first = sendFastLevel
    await initTarget()
    expect(sendFastLevel).toBe(first)
    resetTargetController()
    expect(unsubscribed).toBe(true)
  })
})

describe('the fast level', () => {
  it('reaches the store', () => {
    sendFastLevel(-37.2)
    expect(target().fastDbfs).toBe(-37.2)
  })

  it('"still no level" is not stored again and again', () => {
    const before = target()
    sendFastLevel(null)
    sendFastLevel(null)
    expect(target()).toBe(before)
  })

  it('is forgotten when the meter stops, instead of staying frozen on the gauge', () => {
    sendFastLevel(-37.2)
    store().setMeterStatus({ ...RUNNING, state: 'unavailable', activeDevice: null, error: 'gone' })
    expect(target().fastDbfs).toBeNull()
  })
})

describe('an attempt', () => {
  it('goes through practice, countdown and recording, and ends on the result', () => {
    startTargetRun()
    expect(target().phase).toBe('practice')
    seconds(4.9)
    expect(target().phase).toBe('practice')

    seconds(0.1)
    expect(target()).toMatchObject({ phase: 'countdown', countdownLeft: 3 })
    seconds(1)
    expect(target().countdownLeft).toBe(2)
    seconds(1)
    expect(target().countdownLeft).toBe(1)

    seconds(1)
    expect(target().phase).toBe('recording')
    for (let i = 0; i < 7; i++) sendFastLevel(INSIDE)
    for (let i = 0; i < 3; i++) sendFastLevel(OUTSIDE)
    seconds(9.9)
    expect(target().phase).toBe('recording')

    seconds(0.1)
    expect(target()).toMatchObject({
      phase: 'result',
      result: { percent: 70, passPercent: 60, passed: true }
    })
  })

  it('only counts what is heard during the recording', () => {
    startTargetRun()
    for (let i = 0; i < 20; i++) sendFastLevel(INSIDE) // practice
    seconds(5)
    for (let i = 0; i < 20; i++) sendFastLevel(INSIDE) // countdown
    seconds(3)
    sendFastLevel(OUTSIDE)
    sendFastLevel(OUTSIDE)
    sendFastLevel(INSIDE)
    seconds(10)
    expect(target().result).toEqual({ percent: 33, passPercent: 60, passed: false })
  })

  it('skips the practice when it lasts 0 seconds', () => {
    store().setTargetSettings({ ...SETTINGS, practiceSeconds: 0 })
    startTargetRun()
    expect(target()).toMatchObject({ phase: 'countdown', countdownLeft: 3 })
    seconds(3)
    expect(target().phase).toBe('recording')
  })

  it('does not start without a running meter', () => {
    store().setMeterStatus({ ...RUNNING, state: 'starting' })
    startTargetRun()
    expect(target().phase).toBe('idle')
  })

  it('cannot be started while one is in progress', () => {
    startTargetRun()
    seconds(3)
    startTargetRun()
    // The practice started 3 s ago still ends 2 s later, not 5.
    seconds(2)
    expect(target().phase).toBe('countdown')
  })

  it('is cancelled by a stop: nothing happens afterwards', () => {
    startTargetRun()
    seconds(6)
    expect(target().phase).toBe('countdown')
    stopTargetRun()
    expect(target().phase).toBe('idle')
    seconds(60)
    expect(target()).toMatchObject({ phase: 'idle', result: null })
  })

  it('started again after a stop runs on its own clock, not the cancelled one', () => {
    startTargetRun()
    seconds(4)
    stopTargetRun()
    startTargetRun()
    // The cancelled attempt would have reached its countdown now.
    seconds(1)
    expect(target().phase).toBe('practice')
    seconds(4)
    expect(target().phase).toBe('countdown')
  })

  it('is cancelled, with a notice, when the meter stops', () => {
    startTargetRun()
    seconds(8)
    sendFastLevel(INSIDE)
    store().setMeterStatus({ ...RUNNING, state: 'unavailable', activeDevice: null, error: 'gone' })
    expect(target()).toMatchObject({ phase: 'idle', notice: 'meter-lost', fastDbfs: null })
    seconds(60)
    expect(target()).toMatchObject({ phase: 'idle', result: null })
  })

  it('has its result cleared by a stop', () => {
    startTargetRun()
    seconds(8)
    sendFastLevel(INSIDE)
    seconds(10)
    expect(target().phase).toBe('result')
    stopTargetRun()
    expect(target()).toMatchObject({ phase: 'idle', result: null })
  })

  it('keeps the voice out of the PA from the start to the result', () => {
    useAppStore.setState({ micEnabled: true })
    expect(isMicAudible(store())).toBe(true)
    startTargetRun()
    expect(isMicAudible(store())).toBe(false)
    seconds(8)
    expect(isMicAudible(store())).toBe(false)
    sendFastLevel(INSIDE)
    seconds(10)
    expect(target().phase).toBe('result')
    expect(isMicAudible(store())).toBe(true)
  })
})

describe('the audience screen', () => {
  it('follows the attempt: the gauge in each phase, then the verdict alone', () => {
    startTargetRun()
    expect(lastScreen()).toEqual({
      phase: 'target-practice',
      gauge: { level: null, ...BAND, inside: false, heat: 0 },
      durationMs: 5000
    })

    sendFastLevel(INSIDE)
    expect(lastScreen()).toEqual({
      phase: 'target-practice',
      gauge: { level: 0.5, ...BAND, inside: true, heat: 0 },
      durationMs: 5000
    })

    seconds(5)
    expect(lastScreen()).toEqual({
      phase: 'target-countdown',
      gauge: { level: 0.5, ...BAND, inside: true, heat: 0 },
      secondsLeft: 3
    })
    seconds(2)
    expect(lastScreen()).toMatchObject({ phase: 'target-countdown', secondsLeft: 1 })

    seconds(1)
    sendFastLevel(OUTSIDE)
    expect(lastScreen()).toEqual({
      phase: 'target-recording',
      gauge: { level: 0.2, ...BAND, inside: false, heat: 1 },
      durationMs: 10000
    })

    seconds(10)
    // A yes or a no: the share of time is not sent to the public's screen.
    expect(lastScreen()).toEqual({ phase: 'target-result', passed: false })
  })

  it('shows the band the attempt started with, even if the fields change meanwhile', () => {
    startTargetRun()
    store().setTargetSettings({ ...SETTINGS, centre: 80 })
    sendFastLevel(INSIDE)
    expect(lastScreen()).toMatchObject({ gauge: { ...BAND, inside: true } })
  })

  it('opens on the waiting screen: the band, and no needle', async () => {
    sendFastLevel(INSIDE)
    await openTargetDisplay()
    expect(updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'target-ready',
      gauge: { level: null, ...BAND, inside: false, heat: 0 }
    })
    expect(openVoteDisplay).toHaveBeenCalledTimes(1)
  })

  it('goes back to the waiting screen when the attempt is stopped or its result cleared', () => {
    startTargetRun()
    stopTargetRun()
    expect(lastScreen()).toMatchObject({ phase: 'target-ready' })

    startTargetRun()
    seconds(8)
    sendFastLevel(INSIDE)
    seconds(10)
    expect(lastScreen()).toMatchObject({ phase: 'target-result' })
    stopTargetRun()
    expect(lastScreen()).toMatchObject({ phase: 'target-ready' })
  })

  it('is not sent the same screen twice', () => {
    startTargetRun()
    sendFastLevel(INSIDE)
    const sent = updateVoteDisplay.mock.calls.length
    sendFastLevel(INSIDE)
    sendFastLevel(INSIDE)
    expect(updateVoteDisplay).toHaveBeenCalledTimes(sent)
  })
})

describe('sharing the audience screen with the vote', () => {
  beforeEach(() => {
    initVoteDisplayController()
  })

  it('keeps the screen while no vote exists, whatever else changes in the app', async () => {
    await openTargetDisplay()
    updateVoteDisplay.mockClear()
    // Any change of the store wakes the vote's controller, which has nothing new to show.
    useAppStore.setState({ micEnabled: true })
    sendFastLevel(INSIDE)
    expect(updateVoteDisplay).not.toHaveBeenCalled()

    startTargetRun()
    sendFastLevel(OUTSIDE)
    expect(lastScreen()).toMatchObject({ phase: 'target-practice' })
  })

  it('leaves the vote on screen while the target is only being set up', async () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    updateVoteDisplay.mockClear()
    await saveTargetSettings({ ...SETTINGS, centre: 70 })
    sendFastLevel(INSIDE)
    expect(updateVoteDisplay).not.toHaveBeenCalled()
  })

  it('shows a change of band at once when the target has the screen', async () => {
    await openTargetDisplay()
    await saveTargetSettings({ ...SETTINGS, centre: 70 })
    expect(lastScreen()).toEqual({
      phase: 'target-ready',
      gauge: { level: null, low: 0.6, high: 0.8, inside: false, heat: 0 }
    })
  })

  it('follows a change of the meter scale too', async () => {
    await openTargetDisplay()
    updateVoteDisplay.mockClear()
    // Nothing the gauge shows depends on the scale while it waits: same screen, nothing sent.
    store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -60, topDbfs: 0 } })
    expect(updateVoteDisplay).not.toHaveBeenCalled()
  })

  it('takes the screen from the vote when an attempt starts', () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    startTargetRun()
    expect(lastScreen()).toMatchObject({ phase: 'target-practice' })
  })

  it('does not take the screen back from the vote once its result is up', () => {
    startTargetRun()
    seconds(8)
    sendFastLevel(INSIDE)
    seconds(10)
    expect(lastScreen()).toMatchObject({ phase: 'target-result' })

    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    expect(lastScreen()).toEqual({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
    // The meter keeps sending levels: the result must not come back over the vote.
    sendFastLevel(OUTSIDE)
    sendFastLevel(INSIDE)
    expect(lastScreen()).toEqual({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
  })

  it('lets the vote show again a screen the target had replaced', async () => {
    store().newVote(2, NOW, ['Pizza', 'Sushi'])
    startTargetRun()
    stopTargetRun()
    expect(lastScreen()).toMatchObject({ phase: 'target-ready' })
    store().takeStarted()
    expect(lastScreen()).toEqual({ phase: 'recording', takeNumber: 1, label: 'Pizza' })
  })
})

describe('saving the settings', () => {
  it('applies them at once, then keeps what was saved', async () => {
    let finish: (settings: TargetSettings) => void = () => {}
    setTargetSettings.mockImplementation(
      () => new Promise<TargetSettings>((resolve) => (finish = resolve))
    )
    const saving = saveTargetSettings({ ...SETTINGS, width: 30 })
    expect(target().settings.width).toBe(30)
    finish({ ...SETTINGS, width: 30 })
    await saving
    expect(setTargetSettings).toHaveBeenCalledWith({ ...SETTINGS, width: 30 })
    expect(target().settings).toEqual({ ...SETTINGS, width: 30 })
  })

  it('brings a value back inside its limits before applying it', async () => {
    // The main process has not answered yet: what applies meanwhile is already valid.
    setTargetSettings.mockImplementation(() => new Promise<TargetSettings>(() => {}))
    void saveTargetSettings({ ...SETTINGS, centre: 400 })
    expect(target().settings.centre).toBe(100)
  })

  it('keeps the new settings in use and tells the operator when they cannot be saved', async () => {
    setTargetSettings.mockImplementation(() => Promise.reject(new Error('read-only disk')))
    await saveTargetSettings({ ...SETTINGS, passPercent: 80 })
    expect(target().settings.passPercent).toBe(80)
    expect(store().notices.at(-1)?.message).toMatch(/not saved.*read-only disk/)
  })
})
