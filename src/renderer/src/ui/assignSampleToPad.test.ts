// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const decodeAndCacheSampleMock = vi.fn(() => Promise.resolve({} as AudioBuffer))
const releaseSampleMock = vi.fn()

vi.mock('../audio/sampleCache', () => ({
  decodeAndCacheSample: decodeAndCacheSampleMock,
  releaseSample: releaseSampleMock
}))

beforeEach(() => {
  decodeAndCacheSampleMock.mockClear()
  releaseSampleMock.mockClear()
})

describe('assignSampleToPad', () => {
  it('decodes the file and assigns it to the pad with a base-name-without-extension label', async () => {
    const { useAppStore } = await import('../store/appStore')
    const { assignSampleToPad } = await import('./assignSampleToPad')

    await assignSampleToPad('deck1-sampler-1', '/music/kick.wav')

    expect(decodeAndCacheSampleMock).toHaveBeenCalledWith('/music/kick.wav')
    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
  })

  it('releases the old cached buffer when reassigning to a different file', async () => {
    const { assignSampleToPad } = await import('./assignSampleToPad')

    await assignSampleToPad('deck1-sampler-2', '/music/kick.wav')
    await assignSampleToPad('deck1-sampler-2', '/music/snare.wav')

    expect(releaseSampleMock).toHaveBeenCalledWith('/music/kick.wav')
  })

  it('does not release anything on first assignment (no previous file)', async () => {
    const { assignSampleToPad } = await import('./assignSampleToPad')

    await assignSampleToPad('deck1-sampler-3', '/music/kick.wav')

    expect(releaseSampleMock).not.toHaveBeenCalled()
  })

  it('does not release when reassigning the same file to the same pad', async () => {
    const { assignSampleToPad } = await import('./assignSampleToPad')

    await assignSampleToPad('deck1-sampler-4', '/music/kick.wav')
    releaseSampleMock.mockClear()
    await assignSampleToPad('deck1-sampler-4', '/music/kick.wav')

    expect(releaseSampleMock).not.toHaveBeenCalled()
  })
})
