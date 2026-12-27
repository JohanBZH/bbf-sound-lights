import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'

class FakeAudioParam {
  value = 0
  cancelScheduledValues = vi.fn()
  setValueAtTime = vi.fn()
  linearRampToValueAtTime = vi.fn((target: number) => {
    this.value = target
  })
}

class FakeGainNode {
  gain = new FakeAudioParam()
  connect = vi.fn()
}

class FakeStreamSource {
  connect = vi.fn()
  disconnect = vi.fn()
}

const createdGains: FakeGainNode[] = []
const createdSources: FakeStreamSource[] = []

const fakeCtx = {
  currentTime: 0,
  createGain: () => {
    const gain = new FakeGainNode()
    createdGains.push(gain)
    return gain
  },
  createMediaStreamSource: () => {
    const node = new FakeStreamSource()
    createdSources.push(node)
    return node
  }
}

vi.mock('./audioContext', () => ({ getAudioContext: () => fakeCtx }))

const channel2Volume = new FakeGainNode()
vi.mock('./audioEngine', () => ({
  getChannelVolumeInput: (channel: 1 | 2) => (channel === 2 ? channel2Volume : null)
}))

function fakeStream(): { getTracks: () => { stop: ReturnType<typeof vi.fn> }[] } {
  const track = { stop: vi.fn() }
  return { getTracks: () => [track] }
}

const getUserMedia = vi.fn(() => Promise.resolve(fakeStream()))
const enumerateDevices = vi.fn(() =>
  Promise.resolve([
    { kind: 'audioinput', label: 'Audio interne', deviceId: 'internal-id' },
    { kind: 'audioinput', label: 'Nor-Tec streaming mic', deviceId: 'nortec-id' }
  ])
)
vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } })

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function setDevice(name: string): void {
  useAppStore.getState().setMeterStatus({
    state: 'running',
    preferred: 'usb',
    activeDevice: { id: name, name, kind: 'usb' },
    fallback: false,
    error: null
  })
}

let micGain: FakeGainNode

describe('micInput', () => {
  beforeAll(async () => {
    useAppStore.setState({ soundcheck: initialSoundcheckState, micEnabled: false })
    const { initMicInput } = await import('./micInput')
    initMicInput()
    micGain = createdGains[0]
  })

  beforeEach(() => {
    getUserMedia.mockClear()
  })

  it('wires a silent gain into channel B and opens no stream until first use', () => {
    expect(micGain.connect).toHaveBeenCalledWith(channel2Volume)
    expect(micGain.gain.value).toBe(0)
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('opens the meter device on first enable, raw except noise suppression, and ramps up', async () => {
    setDevice('Nor-Tec streaming mic')
    useAppStore.getState().toggleMic()
    await flush()

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { exact: 'nortec-id' },
        noiseSuppression: true,
        autoGainControl: false,
        echoCancellation: false
      }
    })
    expect(createdSources.at(-1)!.connect).toHaveBeenCalledWith(micGain)
    expect(micGain.gain.value).toBe(1)
  })

  it('goes silent while a take records and comes back after it, without touching micEnabled', () => {
    useAppStore.getState().newVote(2, new Date())
    useAppStore.getState().takeStarted()
    expect(micGain.gain.value).toBe(0)
    expect(useAppStore.getState().micEnabled).toBe(true)

    useAppStore
      .getState()
      .takeFinished({ maxDbfs: null, durationMs: 0, clipped: false, device: null }, new Date())
    expect(micGain.gain.value).toBe(1)
  })

  it('reopens on the new device when the meter switches device', async () => {
    setDevice('Audio interne')
    await flush()
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: expect.objectContaining({ deviceId: { exact: 'internal-id' } })
      })
    )
  })

  it('ramps to silence when switched off', () => {
    useAppStore.getState().toggleMic()
    expect(micGain.gain.value).toBe(0)
  })
})
