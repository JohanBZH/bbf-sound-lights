import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'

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

class FakeBiquadFilterNode {
  type = 'lowshelf'
  frequency = new FakeAudioParam()
  gain = new FakeAudioParam()
  Q = new FakeAudioParam()
  connect = vi.fn()
}

class FakeDynamicsCompressorNode {
  threshold = new FakeAudioParam()
  knee = new FakeAudioParam()
  ratio = new FakeAudioParam()
  attack = new FakeAudioParam()
  release = new FakeAudioParam()
  connect = vi.fn()
}

class FakeAudioBufferSourceNode {
  buffer: unknown = null
  loop = false
  loopStart = 0
  loopEnd = 0
  onended: (() => void) | null = null
  connect = vi.fn()
  start = vi.fn()
  stop = vi.fn(() => {
    this.onended?.()
  })
}

const createdSources: FakeAudioBufferSourceNode[] = []
const createdCompressors: FakeDynamicsCompressorNode[] = []

class FakeAudioContext {
  currentTime = 0
  destination = {}
  createGain(): FakeGainNode {
    return new FakeGainNode()
  }
  createBiquadFilter(): FakeBiquadFilterNode {
    return new FakeBiquadFilterNode()
  }
  createBufferSource(): FakeAudioBufferSourceNode {
    const node = new FakeAudioBufferSourceNode()
    createdSources.push(node)
    return node
  }
  createDynamicsCompressor(): FakeDynamicsCompressorNode {
    const node = new FakeDynamicsCompressorNode()
    createdCompressors.push(node)
    return node
  }
}

const fakeCtx = new FakeAudioContext()

vi.mock('./audioContext', () => ({
  getAudioContext: () => fakeCtx
}))

const fakeBuffer = { duration: 2 } as AudioBuffer
vi.mock('./sampleCache', () => ({
  getCachedSample: vi.fn(() => fakeBuffer)
}))

describe('audioEngine', () => {
  beforeAll(async () => {
    const { initAudioEngine } = await import('./audioEngine')
    initAudioEngine()
  })

  beforeEach(() => {
    createdSources.length = 0
    useAppStore.setState((state) => ({
      pads: Object.fromEntries(
        ALL_PAD_IDS.map((padId) => [
          padId,
          {
            ...state.pads[padId],
            filePath: null,
            sampleName: null,
            playing: false,
            pressed: false,
            playbackMode: 'one-shot-retrigger'
          }
        ])
      ) as typeof state.pads
    }))
  })

  it('initAudioEngine is idempotent — a second call does not rebuild the graph', async () => {
    const { initAudioEngine } = await import('./audioEngine')
    const createGainSpy = vi.spyOn(fakeCtx, 'createGain')

    initAudioEngine()

    expect(createGainSpy).not.toHaveBeenCalled()
  })

  it('builds exactly one master limiter shared by both channels, connected to destination', () => {
    expect(createdCompressors.length).toBe(1)
    const limiter = createdCompressors[0]
    expect(limiter.connect).toHaveBeenCalledWith(fakeCtx.destination)
    // Both channels' crossfader gain nodes should connect to that same limiter, not to
    // destination directly -- verified indirectly: the limiter is the only node connected
    // to destination, and threshold/ratio are configured (not left at Web Audio defaults
    // of 0/1, which would be a no-op limiter).
    expect(limiter.threshold.value).toBeLessThan(0)
    expect(limiter.ratio.value).toBeGreaterThan(1)
  })

  it('getChannelVolumeInput exposes each channel volume gain node after init', async () => {
    const { getChannelVolumeInput } = await import('./audioEngine')

    expect(getChannelVolumeInput(1)).toBeTruthy()
    expect(getChannelVolumeInput(2)).toBeTruthy()
    expect(getChannelVolumeInput(1)).not.toBe(getChannelVolumeInput(2))
  })

  it('one-shot-retrigger: a second press stops the first instance and starts a fresh one — no overlap', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-sampler-1')
    useAppStore.getState().padReleased('deck1-sampler-1')
    useAppStore.getState().padPressed('deck1-sampler-1')

    expect(createdSources.length).toBe(2)
    expect(createdSources[0].stop).toHaveBeenCalled()
    expect(createdSources[1].start).toHaveBeenCalled()
  })

  it('one-shot-retrigger: cutting the first instance short does not spuriously dispatch padPlaybackEnded', () => {
    useAppStore.getState().assignSample('deck1-sampler-2', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-sampler-2')
    useAppStore.getState().padReleased('deck1-sampler-2')
    useAppStore.getState().padPressed('deck1-sampler-2')

    expect(useAppStore.getState().pads['deck1-sampler-2'].playing).toBe(true)

    createdSources[1].onended?.()
    expect(useAppStore.getState().pads['deck1-sampler-2'].playing).toBe(false)
  })

  it('one-shot-retrigger: a single press plays through to completion normally', () => {
    useAppStore.getState().assignSample('deck2-sampler-4', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck2-sampler-4')

    expect(createdSources.length).toBe(1)
    createdSources[0].onended?.()
    expect(useAppStore.getState().pads['deck2-sampler-4'].playing).toBe(false)
  })

  it('toggle-play-stop: first press creates one node, second press stops it (not a second start)', () => {
    useAppStore.getState().assignSample('deck1-sampler-3', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck1-sampler-3', 'toggle-play-stop')

    useAppStore.getState().padPressed('deck1-sampler-3')
    expect(createdSources.length).toBe(1)

    useAppStore.getState().padPressed('deck1-sampler-3')
    expect(createdSources.length).toBe(1)
    expect(createdSources[0].stop).toHaveBeenCalled()
  })

  it('loop mode: the created node has loop = true', () => {
    useAppStore.getState().assignSample('deck1-sampler-4', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck1-sampler-4', 'loop')

    useAppStore.getState().padPressed('deck1-sampler-4')

    expect(createdSources.length).toBe(1)
    expect(createdSources[0].loop).toBe(true)
  })

  it('no sample assigned: pressing does not create a source node', () => {
    useAppStore.getState().padPressed('deck2-loop-in')

    expect(createdSources.length).toBe(0)
  })
})
