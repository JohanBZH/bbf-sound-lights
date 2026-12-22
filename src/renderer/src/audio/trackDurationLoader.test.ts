import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'

const getTrackDurations = vi.fn((filePaths: string[]) =>
  Promise.resolve(Object.fromEntries(filePaths.map((filePath) => [filePath, 100])))
)

vi.stubGlobal('window', { api: { getTrackDurations } })

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('trackDurationLoader', () => {
  beforeAll(async () => {
    const { initTrackDurationLoader } = await import('./trackDurationLoader')
    initTrackDurationLoader()
  })

  beforeEach(() => {
    getTrackDurations.mockClear()
  })

  it('fetches durations for every track as soon as a playlist is loaded on a deck', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.flac' }], 'set')
    await flushMicrotasks()

    expect(getTrackDurations).toHaveBeenCalledWith(['/music/a.mp3', '/music/b.flac'])
    expect(useAppStore.getState().trackDurations['/music/a.mp3']).toBe(100)
    expect(useAppStore.getState().trackDurations['/music/b.flac']).toBe(100)
  })

  it('only asks for paths it has not already requested', async () => {
    useAppStore.getState().addQueueTrack(2, '/music/a.mp3')
    useAppStore.getState().addQueueTrack(2, '/music/c.wav')
    await flushMicrotasks()

    expect(getTrackDurations).toHaveBeenCalledTimes(1)
    expect(getTrackDurations).toHaveBeenCalledWith(['/music/c.wav'])
  })

  it('does not overwrite a duration recorded by playback while the request was in flight', async () => {
    let resolve: (value: Record<string, number>) => void = () => {}
    getTrackDurations.mockImplementationOnce(
      () => new Promise<Record<string, number>>((r) => (resolve = r))
    )

    useAppStore.getState().addQueueTrack(1, '/music/d.mp3')
    useAppStore.getState().setTrackDuration('/music/d.mp3', 42)
    resolve({ '/music/d.mp3': 41.9 })
    await flushMicrotasks()

    expect(useAppStore.getState().trackDurations['/music/d.mp3']).toBe(42)
  })
})
