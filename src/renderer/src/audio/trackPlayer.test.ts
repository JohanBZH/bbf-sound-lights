// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'

class FakeAudioParam {
  value = 0
}

class FakeGainNode {
  gain = new FakeAudioParam()
  connect = vi.fn()
}

class FakeMediaElementAudioSourceNode {
  connect = vi.fn()
}

class FakeAudioElement {
  src = ''
  duration = 0
  currentTime = 0
  onended: (() => void) | null = null
  onloadedmetadata: (() => void) | null = null
  ontimeupdate: (() => void) | null = null
  play = vi.fn(() => Promise.resolve())
  pause = vi.fn()
}

const createdAudioElements: FakeAudioElement[] = []

class FakeAudioContext {
  createGain(): FakeGainNode {
    return new FakeGainNode()
  }
  createMediaElementSource(): FakeMediaElementAudioSourceNode {
    return new FakeMediaElementAudioSourceNode()
  }
}

const fakeCtx = new FakeAudioContext()

vi.mock('./audioContext', () => ({
  getAudioContext: () => fakeCtx
}))

const channelVolumeInputs: Record<1 | 2, FakeGainNode> = {
  1: new FakeGainNode(),
  2: new FakeGainNode()
}

vi.mock('./audioEngine', () => ({
  getChannelVolumeInput: (channel: 1 | 2) => channelVolumeInputs[channel]
}))

class FakeAudioConstructor {
  constructor() {
    const el = new FakeAudioElement()
    createdAudioElements.push(el)
    return el
  }
}

vi.stubGlobal('Audio', FakeAudioConstructor)

// jsdom does not implement createObjectURL/revokeObjectURL -- stub them so loadTrack's
// Blob-object-URL approach (the fix for file:// being blocked cross-origin in dev mode) is
// testable without a real browser.
let objectUrlCounter = 0
URL.createObjectURL = vi.fn(() => `blob:mock-${objectUrlCounter++}`)
URL.revokeObjectURL = vi.fn()

const readFileBytes = vi.fn(() => Promise.resolve(new ArrayBuffer(8)))

Object.defineProperty(window, 'api', {
  configurable: true,
  value: { readFileBytes }
})

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('trackPlayer', () => {
  beforeAll(async () => {
    const { initTrackPlayer } = await import('./trackPlayer')
    initTrackPlayer()
  })

  beforeEach(() => {
    useAppStore.setState({
      queue1: {
        tracks: [],
        focusIndex: null,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: null
      },
      queue2: {
        tracks: [],
        focusIndex: null,
        playingIndex: null,
        playing: false,
        repeatMode: 'off',
        loadedPlaylistName: null
      },
      trackDurations: {},
      trackPositions: {}
    })
    createdAudioElements.forEach((el) => {
      el.play.mockClear()
      el.pause.mockClear()
      el.src = ''
    })
    readFileBytes.mockClear()
  })

  it('creates exactly one audio element per channel at init', () => {
    expect(createdAudioElements.length).toBe(2)
  })

  it('focusing then pressing play reads the file bytes and starts playback via a Blob object URL', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(readFileBytes).toHaveBeenCalledWith('/music/a.mp3')
    expect(channel1Audio.src).toMatch(/^blob:/)
    expect(channel1Audio.play).toHaveBeenCalled()
  })

  it('builds the Blob with a MIME type derived from the file extension, not an empty/untyped Blob', async () => {
    // A Blob with no `type` has nothing for a blob: URL to identify its format by --
    // Chromium then silently refuses to play it (no error, no sound). This is the actual
    // root cause behind "the button reacts but nothing plays" -- regression-test it directly.
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/song.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const createObjectURLMock = URL.createObjectURL as unknown as ReturnType<typeof vi.fn>
    const [blob] = createObjectURLMock.mock.calls.at(-1) as [Blob]
    expect(blob.type).toBe('audio/mpeg')
  })

  it('focusing without pressing play does not read the file or start anything', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().setQueueFocus(1, 0)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(readFileBytes).not.toHaveBeenCalled()
    expect(channel1Audio.src).toBe('')
    expect(channel1Audio.play).not.toHaveBeenCalled()
  })

  it('toggling play/pause on the already-playing track calls play/pause on that channel element', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()

    useAppStore.getState().togglePlayStop(1)
    expect(channel1Audio.pause).toHaveBeenCalled()

    useAppStore.getState().togglePlayStop(1)
    expect(channel1Audio.play).toHaveBeenCalled()
  })

  it('the channel-2 element is unaffected by channel-1 queue changes', async () => {
    const [, channel2Audio] = createdAudioElements

    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    expect(channel2Audio.play).not.toHaveBeenCalled()
    expect(channel2Audio.src).toBe('')
  })

  it('the native ended event dispatches queueTrackEnded for that channel', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    channel1Audio.onended?.()

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
  })

  it('with repeatMode "track", the native ended event restarts the same track instead of advancing', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'track' } }))
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    channel1Audio.currentTime = 42
    channel1Audio.play.mockClear()
    channel1Audio.onended?.()

    expect(channel1Audio.currentTime).toBe(0)
    expect(channel1Audio.play).toHaveBeenCalled()
    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
  })

  it('with repeatMode "queue", the native ended event on the last track wraps to the first', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'queue' } }))
    useAppStore.getState().setQueueFocus(1, 1)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    channel1Audio.onended?.()

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('the native loadedmetadata event records the duration for the loaded file path', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    channel1Audio.duration = 42
    channel1Audio.onloadedmetadata?.()

    expect(useAppStore.getState().trackDurations['/music/a.mp3']).toBe(42)
  })

  it('the native timeupdate event records the current playback position for the loaded file path', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    channel1Audio.currentTime = 12.5
    channel1Audio.ontimeupdate?.()

    expect(useAppStore.getState().trackPositions['/music/a.mp3']).toBe(12.5)
  })

  it('seek sets currentTime on the given channel element without affecting the other channel', async () => {
    const { seek } = await import('./trackPlayer')
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()
    const [channel1Audio, channel2Audio] = createdAudioElements

    seek(1, 30)

    expect(channel1Audio.currentTime).toBe(30)
    expect(channel2Audio.currentTime).toBe(0)
  })
})
