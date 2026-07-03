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

  it('releaseSample removes the cache entry so the next call re-decodes', async () => {
    const { decodeAndCacheSample, releaseSample } = await import('./sampleCache')

    await decodeAndCacheSample('/music/kick.wav')
    releaseSample('/music/kick.wav')
    await decodeAndCacheSample('/music/kick.wav')

    expect(decodeAudioDataMock).toHaveBeenCalledTimes(2)
  })

  it('getCachedSample returns undefined for an unassigned path', async () => {
    const { getCachedSample } = await import('./sampleCache')

    expect(getCachedSample('/music/missing.wav')).toBeUndefined()
  })
})
