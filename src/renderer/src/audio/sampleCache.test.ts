// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const decodeAudioDataMock = vi.fn((): Promise<AudioBuffer> =>
  Promise.resolve({ duration: 1 } as AudioBuffer)
)

class FakeAudioContext {
  decodeAudioData = decodeAudioDataMock
}

beforeEach(() => {
  vi.resetModules()
  decodeAudioDataMock.mockClear()
  vi.stubGlobal('AudioContext', FakeAudioContext)
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      readFileBytes: vi.fn(() => Promise.resolve(new ArrayBuffer(4)))
    }
  })
})

describe('sampleCache', () => {
  it('decodeAndCacheSample decodes once and caches by file path', async () => {
    const { decodeAndCacheSample } = await import('./sampleCache')

    const first = await decodeAndCacheSample('/music/kick.wav')
    const second = await decodeAndCacheSample('/music/kick.wav')

    expect(first).toBe(second)
    expect(decodeAudioDataMock).toHaveBeenCalledTimes(1)
  })

  it('decodes different paths independently', async () => {
    const { decodeAndCacheSample } = await import('./sampleCache')

    await decodeAndCacheSample('/music/kick.wav')
    await decodeAndCacheSample('/music/snare.wav')

    expect(decodeAudioDataMock).toHaveBeenCalledTimes(2)
  })

  it('retainSamples drops every entry that is not in use, so the next call re-decodes it', async () => {
    const { decodeAndCacheSample, getCachedSample, retainSamples } = await import('./sampleCache')

    await decodeAndCacheSample('/music/kick.wav')
    await decodeAndCacheSample('/music/snare.wav')
    retainSamples(['/music/snare.wav'])

    expect(getCachedSample('/music/kick.wav')).toBeUndefined()
    expect(getCachedSample('/music/snare.wav')).toBeDefined()
    await decodeAndCacheSample('/music/kick.wav')
    expect(decodeAudioDataMock).toHaveBeenCalledTimes(3)
  })

  it('two requests for the same file made together share one read and one decode', async () => {
    const { decodeAndCacheSample } = await import('./sampleCache')

    const [first, second] = await Promise.all([
      decodeAndCacheSample('/music/kick.wav'),
      decodeAndCacheSample('/music/kick.wav')
    ])

    expect(first).toBe(second)
    expect(window.api.readFileBytes).toHaveBeenCalledTimes(1)
    expect(decodeAudioDataMock).toHaveBeenCalledTimes(1)
  })

  it('a failed decode rejects, caches nothing, and can be tried again', async () => {
    const { decodeAndCacheSample, getCachedSample } = await import('./sampleCache')
    decodeAudioDataMock.mockRejectedValueOnce(new Error('Unable to decode audio data'))

    await expect(decodeAndCacheSample('/music/broken.wav')).rejects.toThrow('Unable to decode')
    expect(getCachedSample('/music/broken.wav')).toBeUndefined()

    await expect(decodeAndCacheSample('/music/broken.wav')).resolves.toBeDefined()
  })

  it('pinSample puts a decoded buffer back after it was dropped', async () => {
    const { decodeAndCacheSample, getCachedSample, pinSample, retainSamples } =
      await import('./sampleCache')

    const buffer = await decodeAndCacheSample('/music/kick.wav')
    retainSamples([])
    pinSample('/music/kick.wav', buffer)

    expect(getCachedSample('/music/kick.wav')).toBe(buffer)
  })

  it('getCachedSample returns undefined for an unassigned path', async () => {
    const { getCachedSample } = await import('./sampleCache')

    expect(getCachedSample('/music/missing.wav')).toBeUndefined()
  })
})
