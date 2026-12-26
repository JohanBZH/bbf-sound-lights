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
  onerror: (() => void) | null = null
  play = vi.fn((): Promise<void> => Promise.resolve())
  pause = vi.fn()
  load = vi.fn()
  removeAttribute = vi.fn((name: string) => {
    if (name === 'src') this.src = ''
  })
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
// testable without a real browser. Each URL remembers which file it was made from, so a test
// can ask what the element actually holds.
let objectUrlCounter = 0
let lastReadPath = ''
const pathOfUrl = new Map<string, string>()
URL.createObjectURL = vi.fn(() => {
  const url = `blob:mock-${objectUrlCounter++}`
  pathOfUrl.set(url, lastReadPath)
  return url
})
URL.revokeObjectURL = vi.fn()

// By default a read answers on the next microtask. With `holdReads`, each read waits until
// the test settles it, which is how "the operator did something while the file was loading"
// and "the answers came back in a different order" are reproduced.
interface PendingRead {
  path: string
  resolve: () => void
  reject: (error: Error) => void
}
let holdReads = false
let pendingReads: PendingRead[] = []
let missingPaths = new Set<string>()

const enoent = (path: string): Error =>
  new Error(
    `Error invoking remote method 'fs:readFileBytes': Error: ENOENT: no such file or directory, open '${path}'`
  )

const readFileBytes = vi.fn((path: string): Promise<ArrayBuffer> => {
  if (!holdReads) {
    if (missingPaths.has(path)) return Promise.reject(enoent(path))
    lastReadPath = path
    return Promise.resolve(new ArrayBuffer(8))
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    pendingReads.push({
      path,
      resolve: () => {
        lastReadPath = path
        resolve(new ArrayBuffer(8))
      },
      reject
    })
  })
})

Object.defineProperty(window, 'api', {
  configurable: true,
  value: { readFileBytes }
})

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

const pendingRead = (path: string): PendingRead => {
  const read = pendingReads.find((candidate) => candidate.path === path)
  if (!read) throw new Error(`no pending read for ${path}`)
  return read
}

const readPaths = (): string[] => readFileBytes.mock.calls.map(([path]) => path)
const heldBy = (element: FakeAudioElement): string | undefined => pathOfUrl.get(element.src)
const queue1 = (): ReturnType<typeof useAppStore.getState>['queue1'] =>
  useAppStore.getState().queue1

const emptyQueue = {
  tracks: [],
  focusIndex: null,
  playingIndex: null,
  playing: false,
  repeatMode: 'off' as const,
  loadedPlaylistName: null
}

const unhandledRejections: unknown[] = []
process.on('unhandledRejection', (reason) => unhandledRejections.push(reason))

// File-level hooks: they apply to every describe block below.
beforeAll(async () => {
  const { initTrackPlayer } = await import('./trackPlayer')
  initTrackPlayer()
})

beforeEach(async () => {
  holdReads = false
  pendingReads = []
  missingPaths = new Set()
  // Emptying the queues makes the player release whatever the previous test left loaded.
  useAppStore.setState({
    queue1: { ...emptyQueue },
    queue2: { ...emptyQueue },
    trackDurations: {},
    trackPositions: {},
    trackErrors: {},
    notices: []
  })
  await flushMicrotasks()
  createdAudioElements.forEach((el) => {
    el.play.mockReset()
    el.play.mockImplementation(() => Promise.resolve())
    el.pause.mockClear()
    el.currentTime = 0
    el.src = ''
  })
  readFileBytes.mockClear()
  unhandledRejections.length = 0
})

describe('trackPlayer', () => {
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
    // Pause and resume act on the element: the file is not read again.
    expect(readPaths()).toEqual(['/music/a.mp3'])
  })

  it('moving focus while a track plays sends the element no command', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()
    channel1Audio.pause.mockClear()

    useAppStore.getState().setQueueFocus(1, 1)
    useAppStore.getState().moveQueueFocus(1, -1)

    expect(channel1Audio.play).not.toHaveBeenCalled()
    expect(channel1Audio.pause).not.toHaveBeenCalled()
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
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(1)
    expect(heldBy(channel1Audio)).toBe('/music/b.mp3')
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
    expect(queue1().playingIndex).toBe(0)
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

    expect(queue1().playingIndex).toBe(0)
    expect(queue1().playing).toBe(true)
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

// The player used to reload whenever the playing track's INDEX changed. Editing the list
// around a playing track changes its index without changing the track, so each of these
// re-read the file and called play() again: the music restarted from the beginning.
describe('trackPlayer follows the track, not its position in the list', () => {
  const threeTracks = [
    { filePath: '/music/a.mp3' },
    { filePath: '/music/b.mp3' },
    { filePath: '/music/c.mp3' }
  ]

  async function playTrack(index: number): Promise<FakeAudioElement> {
    useAppStore.getState().loadQueueTracks(1, threeTracks)
    useAppStore.getState().playQueueTrackAt(1, index)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()
    channel1Audio.pause.mockClear()
    readFileBytes.mockClear()
    return channel1Audio
  }

  it('removing a track above the playing one neither reloads nor restarts it', async () => {
    const audio = await playTrack(2)
    const sourceBefore = audio.src

    useAppStore.getState().removeQueueTrack(1, 0)
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(1)
    expect(readFileBytes).not.toHaveBeenCalled()
    expect(audio.play).not.toHaveBeenCalled()
    expect(audio.src).toBe(sourceBefore)
  })

  it('dragging the playing track to another position neither reloads nor restarts it', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().reorderQueueTrack(1, 0, 2)
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(readFileBytes).not.toHaveBeenCalled()
    expect(audio.play).not.toHaveBeenCalled()
  })

  it('sorting the queue neither reloads nor restarts the playing track', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().sortQueueTracks(1, 'desc')
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(readFileBytes).not.toHaveBeenCalled()
    expect(audio.play).not.toHaveBeenCalled()
  })

  it('removing the playing track itself stops it and releases its source', async () => {
    const audio = await playTrack(1)
    const sourceBefore = audio.src

    useAppStore.getState().removeQueueTrack(1, 1)
    await flushMicrotasks()

    expect(queue1().playing).toBe(false)
    expect(audio.pause).toHaveBeenCalled()
    expect(audio.src).toBe('')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(sourceBefore)
  })

  it('replacing the queue while a track plays stops it', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/other.mp3' }])
    await flushMicrotasks()

    expect(audio.pause).toHaveBeenCalled()
    expect(audio.src).toBe('')
  })
})

describe('trackPlayer while a file is being read', () => {
  // Regression: the first click asked for a large file, the second for a small one. The small
  // one answered first and started; then the large one answered and replaced it. The list
  // showed one track as playing while the other was heard.
  it('answers arriving out of order leave the last track asked for in the element', async () => {
    holdReads = true
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/slow.flac' }, { filePath: '/music/fast.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().playQueueTrackAt(1, 1)

    pendingRead('/music/fast.mp3').resolve()
    await flushMicrotasks()
    pendingRead('/music/slow.flac').resolve()
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(queue1().tracks[queue1().playingIndex!].filePath).toBe('/music/fast.mp3')
    expect(heldBy(channel1Audio)).toBe('/music/fast.mp3')
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
  })

  // Regression: whether to play was decided when the load started, so Stop pressed during the
  // load was ignored and the track started anyway, with the button showing "Play".
  it('Stop pressed during the load keeps the track from starting when the file arrives', async () => {
    holdReads = true
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().togglePlayStop(1)

    pendingRead('/music/a.mp3').resolve()
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(queue1().playing).toBe(false)
    expect(channel1Audio.play).not.toHaveBeenCalled()
  })

  it('Play pressed again before the file arrives still starts it, once', async () => {
    holdReads = true
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().togglePlayStop(1)
    useAppStore.getState().togglePlayStop(1)

    pendingRead('/music/a.mp3').resolve()
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(readPaths()).toEqual(['/music/a.mp3'])
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
  })

  it('Stop pressed during the load silences the previous track, which the element still holds', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.pause.mockClear()

    holdReads = true
    useAppStore.getState().skipQueueTrack(1, 1)
    expect(heldBy(channel1Audio)).toBe('/music/a.mp3')
    useAppStore.getState().togglePlayStop(1)

    expect(channel1Audio.pause).toHaveBeenCalled()
  })

  it('the previous track ending during the load does not skip past the track being loaded', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements

    holdReads = true
    useAppStore.getState().skipQueueTrack(1, 1)
    channel1Audio.onended?.() // "a" reaches its end while "b" is still being read
    channel1Audio.currentTime = 99
    channel1Audio.ontimeupdate?.()
    pendingRead('/music/b.mp3').resolve()
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(1)
    expect(heldBy(channel1Audio)).toBe('/music/b.mp3')
    expect(useAppStore.getState().trackPositions['/music/b.mp3']).toBe(0)
  })

  it('seek is ignored while the next track is being read', async () => {
    const { seek } = await import('./trackPlayer')
    holdReads = true
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    const [channel1Audio] = createdAudioElements

    seek(1, 30)

    expect(channel1Audio.currentTime).toBe(0)
  })
})

describe('trackPlayer repeat', () => {
  // Regression: with one track and repeat-queue, the "next" track is the same one. The store
  // kept saying "playing", nothing told the element to start again, and the deck went silent.
  it('repeat-queue on a single-track queue restarts that track when it ends', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'queue' } }))
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.currentTime = 180
    channel1Audio.play.mockClear()

    channel1Audio.onended?.()
    await flushMicrotasks()

    expect(queue1().playing).toBe(true)
    expect(channel1Audio.currentTime).toBe(0)
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
    expect(readPaths()).toEqual(['/music/a.mp3'])
  })

  it('the last track ending with repeat off stops, and Play then starts it again', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()

    channel1Audio.onended?.()
    expect(queue1().playing).toBe(false)
    expect(channel1Audio.play).not.toHaveBeenCalled()

    useAppStore.getState().togglePlayStop(1)
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
  })
})

describe('trackPlayer when a file cannot be played', () => {
  // Regression: a rejected read was never caught. The deck showed "playing" on a track with
  // nothing loaded, forever, and the only trace was an unhandled rejection in the console.
  it('a missing file chosen by the operator stops the deck and says why', async () => {
    missingPaths.add('/music/gone.mp3')
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }, { filePath: '/music/next.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    const state = useAppStore.getState()
    // It stays on the track the operator asked for rather than starting another one.
    expect(state.queue1.playing).toBe(false)
    expect(state.queue1.playingIndex).toBe(0)
    expect(channel1Audio.play).not.toHaveBeenCalled()
    expect(state.trackErrors['/music/gone.mp3']).toBe('file not found')
    expect(state.notices).toHaveLength(1)
    expect(state.notices[0]).toMatchObject({
      kind: 'error',
      message: 'Deck A: cannot play "gone" (file not found).'
    })
    expect(unhandledRejections).toEqual([])
  })

  it('pressing Play again on a failed track retries it', async () => {
    missingPaths.add('/music/usb.mp3')
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/usb.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    missingPaths.clear() // the drive is plugged back in
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(readPaths()).toEqual(['/music/usb.mp3', '/music/usb.mp3'])
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
    expect(queue1().playing).toBe(true)

    // Once the element has read the file, the row is no longer flagged.
    channel1Audio.onloadedmetadata?.()
    expect(useAppStore.getState().trackErrors).toEqual({})
  })

  it('a missing file reached when the previous track ends is skipped, and the music goes on', async () => {
    missingPaths.add('/music/gone.mp3')
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/gone.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()

    channel1Audio.onended?.()
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(queue1().playing).toBe(true)
    expect(heldBy(channel1Audio)).toBe('/music/c.mp3')
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().trackErrors).toEqual({ '/music/gone.mp3': 'file not found' })
  })

  it('a queue of unreadable files on repeat stops at its end instead of looping forever', async () => {
    const paths = ['/usb/1.mp3', '/usb/2.mp3', '/usb/3.mp3', '/usb/4.mp3']
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        ...paths.map((filePath) => ({ filePath }))
      ])
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'queue' } }))
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    paths.forEach((path) => missingPaths.add(path))
    readFileBytes.mockClear()

    createdAudioElements[0].onended?.()
    for (let i = 0; i < 10; i++) await flushMicrotasks()

    // Each file was tried once, then playback stopped on the last one.
    expect(readPaths()).toEqual(paths)
    expect(queue1().playing).toBe(false)
    expect(queue1().playingIndex).toBe(4)
    // One notice for the whole run, counting the failures, not one per file.
    const { notices } = useAppStore.getState()
    expect(notices).toHaveLength(1)
    expect(notices[0].count).toBe(4)
  })

  it('a file the element cannot decode is reported the same way', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/notes.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements

    channel1Audio.onerror?.()

    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.trackErrors['/music/notes.mp3']).toBe('not a playable audio file')
    expect(channel1Audio.src).toBe('')
    expect(state.notices[0].message).toContain('cannot play "notes"')
  })

  it('play() rejected because Stop interrupted it is not an error', async () => {
    const abort = new Error('The play() request was interrupted by a call to pause().')
    abort.name = 'AbortError'
    createdAudioElements[0].play.mockImplementation(() => Promise.reject(abort))
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    expect(useAppStore.getState().notices).toEqual([])
    expect(useAppStore.getState().trackErrors).toEqual({})
    expect(unhandledRejections).toEqual([])
  })

  it('play() rejected for any other reason stops the deck and reports it', async () => {
    const unsupported = new Error('The element has no supported sources.')
    unsupported.name = 'NotSupportedError'
    createdAudioElements[0].play.mockImplementation(() => Promise.reject(unsupported))
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.notices).toHaveLength(1)
    expect(state.trackErrors['/music/a.mp3']).toBe('The element has no supported sources.')
    expect(unhandledRejections).toEqual([])
  })

  it('a failure of a track that was replaced meanwhile is ignored', async () => {
    holdReads = true
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().playQueueTrackAt(1, 1)

    pendingRead('/music/gone.mp3').reject(enoent('/music/gone.mp3'))
    pendingRead('/music/b.mp3').resolve()
    await flushMicrotasks()

    expect(queue1().playing).toBe(true)
    expect(queue1().playingIndex).toBe(1)
    expect(useAppStore.getState().notices).toEqual([])
    expect(heldBy(createdAudioElements[0])).toBe('/music/b.mp3')
  })
})
