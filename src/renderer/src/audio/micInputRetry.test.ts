import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'

class FakeGainNode {
  gain = {
    value: 0,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn()
  }
  connect = vi.fn()
}

const fakeCtx = {
  currentTime: 0,
  createGain: () => new FakeGainNode(),
  createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() })
}

vi.mock('./audioContext', () => ({ getAudioContext: () => fakeCtx }))
vi.mock('./audioEngine', () => ({ getChannelVolumeInput: () => new FakeGainNode() }))

const fakeStream = (): { getTracks: () => { stop: () => void }[] } => ({
  getTracks: () => [{ stop: vi.fn() }]
})

let micWorks = false
const getUserMedia = vi.fn(() =>
  micWorks
    ? Promise.resolve(fakeStream())
    : Promise.reject(new DOMException('Could not start audio source', 'NotReadableError'))
)
const enumerateDevices = vi.fn(() =>
  Promise.resolve([
    { kind: 'audioinput', label: 'Audio interne', deviceId: 'internal-id' },
    { kind: 'audioinput', label: 'Nor-Tec streaming mic', deviceId: 'nortec-id' }
  ])
)
vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } })

function setDevice(name: string): void {
  useAppStore.getState().setMeterStatus({
    state: 'running',
    preferred: 'usb',
    activeDevice: { id: name, name, kind: 'usb' },
    fallback: false,
    error: null
  })
}

/** Lets pending promise callbacks run without moving the clock. */
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)

// Regression: a failed open was retried from its own completion handler, with no delay. With
// a device that kept refusing, that was a loop of back-to-back attempts for as long as the
// mic stayed switched on (39 attempts in 200 ms when measured, as fast as the failures came).
describe('micInput when the microphone cannot be opened', () => {
  let delays: number[]

  beforeEach(async () => {
    vi.useFakeTimers()
    micWorks = false
    useAppStore.setState({ soundcheck: initialSoundcheckState, micEnabled: false, notices: [] })
    const { initMicInput, resetMicInput, MIC_RETRY_DELAYS_MS } = await import('./micInput')
    resetMicInput()
    initMicInput()
    delays = MIC_RETRY_DELAYS_MS
    getUserMedia.mockClear()
    setDevice('Nor-Tec streaming mic')
  })

  afterEach(async () => {
    if (useAppStore.getState().micEnabled) useAppStore.getState().toggleMic()
    await settle()
    vi.useRealTimers()
  })

  it('waits longer and longer between attempts, then keeps the last delay', async () => {
    useAppStore.getState().toggleMic()
    await settle()
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    let attempts = 1
    for (const delay of [...delays, delays.at(-1)!, delays.at(-1)!]) {
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(getUserMedia).toHaveBeenCalledTimes(attempts)
      await vi.advanceTimersByTimeAsync(1)
      attempts += 1
      expect(getUserMedia).toHaveBeenCalledTimes(attempts)
    }
  })

  it('does not try again because something unrelated changed in the store', async () => {
    useAppStore.getState().toggleMic()
    await settle()

    for (let i = 0; i < 50; i++) {
      useAppStore.getState().setTrackPosition('/music/a.mp3', i)
    }
    await settle()

    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('tells the operator once per streak of failures, not once per attempt', async () => {
    useAppStore.getState().toggleMic()
    await settle()
    await vi.advanceTimersByTimeAsync(delays[0] + delays[1])
    expect(getUserMedia).toHaveBeenCalledTimes(3)

    const { notices } = useAppStore.getState()
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ kind: 'warning', count: 1 })
    expect(notices[0].message).toContain('Could not start audio source')
  })

  it('stops retrying when the mic is switched off', async () => {
    useAppStore.getState().toggleMic()
    await settle()

    useAppStore.getState().toggleMic()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('tries a different device straight away instead of waiting for the retry', async () => {
    useAppStore.getState().toggleMic()
    await settle()
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    setDevice('Audio interne')
    await settle()

    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(getUserMedia).toHaveBeenLastCalledWith(
      expect.objectContaining({
        audio: expect.objectContaining({ deviceId: { exact: 'internal-id' } })
      })
    )
  })

  it('once the microphone opens, removes the notice and starts the delays over', async () => {
    useAppStore.getState().toggleMic()
    await settle()
    await vi.advanceTimersByTimeAsync(delays[0])
    expect(getUserMedia).toHaveBeenCalledTimes(2)

    micWorks = true
    await vi.advanceTimersByTimeAsync(delays[1])
    expect(getUserMedia).toHaveBeenCalledTimes(3)
    expect(useAppStore.getState().notices).toEqual([])

    // The device is lost again: the first retry comes after the first, short delay.
    micWorks = false
    setDevice('Audio interne')
    await settle()
    expect(getUserMedia).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(delays[0])
    expect(getUserMedia).toHaveBeenCalledTimes(5)
  })
})
