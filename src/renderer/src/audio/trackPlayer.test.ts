// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { filePathFromMediaUrl, mediaUrlForPath } from '../../../shared/mediaUrl'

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

// What the media protocol would answer for a file, by path. A path that is not here is a
// playable file (200). Set by a test to make a file missing (404), unreadable (403), in a
// format the app does not play (415), or there but not decodable (200, with `undecodable`).
let protocolStatus = new Map<string, number>()
let undecodable = new Set<string>()
const cannotPlay = (path: string): boolean =>
  undecodable.has(path) || (protocolStatus.get(path) ?? 200) >= 400

const notSupported = (): Error => {
  const error = new Error('Failed to load because no supported source was found.')
  error.name = 'NotSupportedError'
  return error
}

class FakeAudioElement {
  crossOrigin: string | null = null
  duration = 0
  currentTime = 0
  error: { message: string } | null = null
  onended: (() => void) | null = null
  onloadedmetadata: (() => void) | null = null
  ontimeupdate: (() => void) | null = null
  onerror: (() => void) | null = null
  // Every source the element was given, in order. "Was the file loaded again?" is a question
  // about this list.
  sourcesGiven: string[] = []
  private source = ''
  get src(): string {
    return this.source
  }
  set src(url: string) {
    this.source = url
    this.sourcesGiven.push(url)
  }
  // Like the real element, measured in Electron 39: a source it cannot use makes play()
  // reject with NotSupportedError AND raises an error event, with the same error whether the
  // file is missing, is not audio, or is in a format the protocol refuses.
  playLikeTheElement = (): Promise<void> => {
    const path = filePathFromMediaUrl(this.source)
    if (path === null || !cannotPlay(path)) return Promise.resolve()
    queueMicrotask(() => this.onerror?.())
    return Promise.reject(notSupported())
  }
  play = vi.fn(this.playLikeTheElement)
  pause = vi.fn()
  load = vi.fn()
  removeAttribute = vi.fn((name: string) => {
    if (name === 'src') this.source = ''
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

// The page asks the protocol why a file failed, with a HEAD request. By default it is
// answered on the next microtask. With `holdAnswers`, each answer waits until the test gives
// it, which is how "the operator did something while the reason was being looked up" is
// reproduced.
interface PendingAnswer {
  path: string
  give: () => void
  fail: () => void
}
let holdAnswers = false
let protocolUnreachable = false
let pendingAnswers: PendingAnswer[] = []

const fetchMock = vi.fn((...[url]: [string, RequestInit?]): Promise<{ status: number }> => {
  const path = filePathFromMediaUrl(url) ?? ''
  const answer = { status: protocolStatus.get(path) ?? 200 }
  if (protocolUnreachable) return Promise.reject(new TypeError('Failed to fetch'))
  if (!holdAnswers) return Promise.resolve(answer)
  return new Promise((resolve, reject) => {
    pendingAnswers.push({
      path,
      give: () => resolve(answer),
      fail: () => reject(new TypeError('Failed to fetch'))
    })
  })
})
vi.stubGlobal('fetch', fetchMock)

// A deck's track is never read by the page: if this is ever called, the whole file is back in
// memory.
const readFileBytes = vi.fn()
Object.defineProperty(window, 'api', {
  configurable: true,
  value: { readFileBytes }
})

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

const pendingAnswer = (path: string): PendingAnswer => {
  const answer = pendingAnswers.find((candidate) => candidate.path === path)
  if (!answer) throw new Error(`the protocol was not asked about ${path}`)
  return answer
}

const heldBy = (element: FakeAudioElement): string | null => filePathFromMediaUrl(element.src)
const pathsGivenTo = (element: FakeAudioElement): (string | null)[] =>
  element.sourcesGiven.map(filePathFromMediaUrl)
const pathsAskedAbout = (): (string | null)[] =>
  fetchMock.mock.calls.map(([url]) => filePathFromMediaUrl(url))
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
  holdAnswers = false
  protocolUnreachable = false
  pendingAnswers = []
  protocolStatus = new Map()
  undecodable = new Set()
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
    el.play.mockImplementation(el.playLikeTheElement)
    el.pause.mockClear()
    el.load.mockClear()
    el.currentTime = 0
    el.removeAttribute('src')
    el.sourcesGiven.length = 0
  })
  fetchMock.mockClear()
  readFileBytes.mockClear()
  unhandledRejections.length = 0
})

describe('trackPlayer', () => {
  it('creates exactly one audio element per channel at init', () => {
    expect(createdAudioElements.length).toBe(2)
  })

  // Measured in Electron 39: without this, a streamed track plays, its position advances, and
  // not one sample reaches the mixer. Nothing fails, so nothing else would notice.
  it('each element asks for its file with CORS, without which the deck would be silent', () => {
    expect(createdAudioElements.map((element) => element.crossOrigin)).toEqual([
      'anonymous',
      'anonymous'
    ])
  })

  it('pressing play gives the element the address of the file and starts it', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().togglePlayStop(1)

    // At once: there is no file to wait for.
    const [channel1Audio] = createdAudioElements
    expect(channel1Audio.src).toBe(mediaUrlForPath('/music/a.mp3'))
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
  })

  // The point of streaming: a 3-hour file read whole took 2.9 GB of memory.
  it('the page never reads the file itself', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/three hours.flac' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().skipQueueTrack(1, 1)
    await flushMicrotasks()

    expect(readFileBytes).not.toHaveBeenCalled()
    // Nor does it ask the protocol anything while all goes well.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a file name full of characters that mean something in a URL is addressed whole', async () => {
    const filePath = '/music/track #1 100% live? a+b & c.mp3'
    useAppStore.getState().loadQueueTracks(1, [{ filePath }])
    useAppStore.getState().playQueueTrackAt(1, 0)

    expect(heldBy(createdAudioElements[0])).toBe(filePath)
  })

  it('focusing without pressing play gives the element nothing and starts nothing', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().setQueueFocus(1, 0)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    expect(channel1Audio.sourcesGiven).toEqual([])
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
    // Pause and resume act on the element: it is not given its file again, which would
    // restart the track from the beginning.
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/a.mp3'])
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

  // The next track is loaded and started from inside the ended handler. The handler then
  // checks whether "the track that ended" should be restarted (repeat), and must not mistake
  // the track it has just started for it.
  it('the track that follows an ended one is started once, not restarted', async () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()
    channel1Audio.sourcesGiven.length = 0

    channel1Audio.onended?.()
    await flushMicrotasks()

    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/b.mp3'])
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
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

  // The seek bar is drawn from this position. While it waited for the element's next
  // timeupdate, a key press on the bar was undone at once: the bar went back to the old
  // position, which was then sent as a second seek.
  it('seek moves the position shown at once, without waiting for the element to report it', async () => {
    const { seek } = await import('./trackPlayer')
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)

    seek(1, 5400)

    expect(useAppStore.getState().trackPositions['/music/a.mp3']).toBe(5400)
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
    channel1Audio.load.mockClear()
    channel1Audio.sourcesGiven.length = 0
    return channel1Audio
  }

  it('removing a track above the playing one neither reloads nor restarts it', async () => {
    const audio = await playTrack(2)
    const sourceBefore = audio.src

    useAppStore.getState().removeQueueTrack(1, 0)
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(1)
    expect(audio.sourcesGiven).toEqual([])
    expect(audio.play).not.toHaveBeenCalled()
    expect(audio.src).toBe(sourceBefore)
  })

  it('dragging the playing track to another position neither reloads nor restarts it', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().reorderQueueTrack(1, 0, 2)
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(audio.sourcesGiven).toEqual([])
    expect(audio.play).not.toHaveBeenCalled()
  })

  it('sorting the queue neither reloads nor restarts the playing track', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().sortQueueTracks(1, 'desc')
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(audio.sourcesGiven).toEqual([])
    expect(audio.play).not.toHaveBeenCalled()
  })

  it('removing the playing track itself stops it and lets go of its file', async () => {
    const audio = await playTrack(1)

    useAppStore.getState().removeQueueTrack(1, 1)
    await flushMicrotasks()

    expect(queue1().playing).toBe(false)
    expect(audio.pause).toHaveBeenCalled()
    expect(audio.src).toBe('')
    // Emptying the attribute is not enough: load() is what makes the element drop the file,
    // and with it the request it had open on the protocol.
    expect(audio.load).toHaveBeenCalledTimes(1)
  })

  it('replacing the queue while a track plays stops it', async () => {
    const audio = await playTrack(0)

    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/other.mp3' }])
    await flushMicrotasks()

    expect(audio.pause).toHaveBeenCalled()
    expect(audio.src).toBe('')
    expect(audio.load).toHaveBeenCalledTimes(1)
  })
})

// Loading used to mean reading the whole file, which took time: the operator could act
// meanwhile, and answers could come back in another order. Giving the element an address
// takes no time, so what the operator asked for last is what the element holds, at once.
describe('trackPlayer changing track', () => {
  it('picking two tracks in a row leaves the last one in the element', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/long.flac' }, { filePath: '/music/short.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().playQueueTrackAt(1, 1)

    const [channel1Audio] = createdAudioElements
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/long.flac', '/music/short.mp3'])
    expect(heldBy(channel1Audio)).toBe('/music/short.mp3')
    expect(queue1().tracks[queue1().playingIndex!].filePath).toBe('/music/short.mp3')
  })

  it('Stop right after choosing a track pauses it, and Play resumes it without reloading', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    const [channel1Audio] = createdAudioElements

    useAppStore.getState().togglePlayStop(1)
    expect(channel1Audio.pause).toHaveBeenCalledTimes(1)

    useAppStore.getState().togglePlayStop(1)
    expect(channel1Audio.play).toHaveBeenCalledTimes(2)
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/a.mp3'])
  })

  it('skipping to the next track resets the position shown for it', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.setState({ trackPositions: { '/music/b.mp3': 99 } })
    useAppStore.getState().playQueueTrackAt(1, 0)

    useAppStore.getState().skipQueueTrack(1, 1)

    expect(useAppStore.getState().trackPositions['/music/b.mp3']).toBe(0)
  })

  it('an event of the element counts for nothing once the deck holds no track', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    useAppStore.getState().removeQueueTrack(1, 0)
    const [channel1Audio] = createdAudioElements

    channel1Audio.currentTime = 12
    channel1Audio.ontimeupdate?.()
    channel1Audio.onloadedmetadata?.()
    channel1Audio.onended?.()
    channel1Audio.onerror?.()
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.trackPositions['/music/a.mp3']).toBe(0)
    expect(state.trackDurations).toEqual({})
    expect(state.notices).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('seek is ignored while the deck holds no track', async () => {
    const { seek } = await import('./trackPlayer')
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    const [channel1Audio] = createdAudioElements

    seek(1, 30)

    expect(channel1Audio.currentTime).toBe(0)
    expect(useAppStore.getState().trackPositions).toEqual({})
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
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/a.mp3'])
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
  it('a missing file chosen by the operator stops the deck and says why', async () => {
    protocolStatus.set('/music/gone.mp3', 404)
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
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/gone.mp3'])
    expect(channel1Audio.src).toBe('')
    expect(state.trackErrors['/music/gone.mp3']).toBe('file not found')
    expect(state.notices).toHaveLength(1)
    expect(state.notices[0]).toMatchObject({
      kind: 'error',
      message: 'Deck A: cannot play "gone" (file not found).'
    })
    expect(unhandledRejections).toEqual([])
  })

  // The element says "I could not play this" and nothing more. The reason comes from the
  // protocol that serves the file, asked about the same address.
  it('the reason is asked of the protocol, once, though the element reports a failure twice', async () => {
    protocolStatus.set('/music/gone.mp3', 404)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    // Twice: the rejected play(), and the error event.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(mediaUrlForPath('/music/gone.mp3'), { method: 'HEAD' })
    expect(useAppStore.getState().notices).toHaveLength(1)
    expect(useAppStore.getState().notices[0].count ?? 1).toBe(1)
  })

  it.each([
    [404, 'file not found'],
    [403, 'permission denied'],
    [415, 'not a supported audio format'],
    [500, 'cannot be read'],
    [416, 'cannot be read']
  ])('the protocol answering %i reads as "%s"', async (status, reason) => {
    protocolStatus.set('/music/a.mp3', status)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    expect(useAppStore.getState().trackErrors['/music/a.mp3']).toBe(reason)
  })

  it('a file the protocol serves but the element cannot decode is not a playable audio file', async () => {
    undecodable.add('/music/notes.mp3')
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/notes.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    const [channel1Audio] = createdAudioElements
    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.trackErrors['/music/notes.mp3']).toBe('not a playable audio file')
    expect(channel1Audio.src).toBe('')
    expect(state.notices[0].message).toContain('cannot play "notes"')
  })

  // A drive unplugged in the middle of a track: the element raises the same error event,
  // long after play() resolved.
  it('a file that goes away while it plays is reported, with the reason it went', async () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/usb/set.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    expect(queue1().playing).toBe(true)

    protocolStatus.set('/usb/set.mp3', 404)
    channel1Audio.onerror?.()
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.trackErrors['/usb/set.mp3']).toBe('file not found')
    expect(state.notices).toHaveLength(1)
  })

  it('a protocol that cannot be asked still gets the failure reported', async () => {
    undecodable.add('/music/a.mp3')
    protocolUnreachable = true
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    expect(queue1().playing).toBe(false)
    expect(useAppStore.getState().trackErrors['/music/a.mp3']).toBe('cannot be read')
    expect(unhandledRejections).toEqual([])
  })

  it('pressing Play again on a failed track retries it', async () => {
    protocolStatus.set('/music/usb.mp3', 404)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/usb.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()
    const [channel1Audio] = createdAudioElements
    channel1Audio.play.mockClear()

    protocolStatus.clear() // the drive is plugged back in
    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/usb.mp3', '/music/usb.mp3'])
    expect(channel1Audio.play).toHaveBeenCalledTimes(1)
    expect(queue1().playing).toBe(true)

    // Once the element has read the file, the row is no longer flagged.
    channel1Audio.onloadedmetadata?.()
    expect(useAppStore.getState().trackErrors).toEqual({})
  })

  it('a track that fails again after a retry is reported again', async () => {
    protocolStatus.set('/music/usb.mp3', 404)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/usb.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    useAppStore.getState().togglePlayStop(1)
    await flushMicrotasks()

    expect(queue1().playing).toBe(false)
    expect(pathsAskedAbout()).toEqual(['/music/usb.mp3', '/music/usb.mp3'])
    expect(useAppStore.getState().notices[0].count).toBe(2)
  })

  it('a missing file reached when the previous track ends is skipped, and the music goes on', async () => {
    protocolStatus.set('/music/gone.mp3', 404)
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
    channel1Audio.sourcesGiven.length = 0

    channel1Audio.onended?.()
    await flushMicrotasks()

    expect(queue1().playingIndex).toBe(2)
    expect(queue1().playing).toBe(true)
    expect(pathsGivenTo(channel1Audio)).toEqual(['/music/gone.mp3', '/music/c.mp3'])
    expect(heldBy(channel1Audio)).toBe('/music/c.mp3')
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
    paths.forEach((path) => protocolStatus.set(path, 404))
    const [channel1Audio] = createdAudioElements
    channel1Audio.sourcesGiven.length = 0

    channel1Audio.onended?.()
    for (let i = 0; i < 10; i++) await flushMicrotasks()

    // Each file was tried once, then playback stopped on the last one.
    expect(pathsGivenTo(channel1Audio)).toEqual(paths)
    expect(queue1().playing).toBe(false)
    expect(queue1().playingIndex).toBe(4)
    // One notice for the whole run, counting the failures, not one per file.
    const { notices } = useAppStore.getState()
    expect(notices).toHaveLength(1)
    expect(notices[0].count).toBe(4)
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
    expect(fetchMock).not.toHaveBeenCalled()
    expect(unhandledRejections).toEqual([])
  })

  it('play() refusing a source the protocol serves fine is a file that is not playable audio', async () => {
    createdAudioElements[0].play.mockImplementation(() => Promise.reject(notSupported()))
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.notices).toHaveLength(1)
    expect(state.trackErrors['/music/a.mp3']).toBe('not a playable audio file')
    expect(unhandledRejections).toEqual([])
  })

  // Not about the file at all: the reason is then whatever play() itself said.
  it('play() rejected for a reason that is not the file is reported in its own words', async () => {
    const notAllowed = new Error('play() failed because the user did not interact first.')
    notAllowed.name = 'NotAllowedError'
    createdAudioElements[0].play.mockImplementation(() => Promise.reject(notAllowed))
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.queue1.playing).toBe(false)
    expect(state.trackErrors['/music/a.mp3']).toBe(
      'play() failed because the user did not interact first.'
    )
  })

  // The reason takes a moment to come back. The operator does not wait for it.
  it('a failure of a track that was replaced meanwhile is ignored', async () => {
    holdAnswers = true
    protocolStatus.set('/music/gone.mp3', 404)
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    useAppStore.getState().playQueueTrackAt(1, 1)
    pendingAnswer('/music/gone.mp3').give()
    await flushMicrotasks()

    expect(queue1().playing).toBe(true)
    expect(queue1().playingIndex).toBe(1)
    expect(useAppStore.getState().notices).toEqual([])
    expect(heldBy(createdAudioElements[0])).toBe('/music/b.mp3')
  })

  it('a failure of a track that was removed meanwhile is ignored', async () => {
    holdAnswers = true
    protocolStatus.set('/music/gone.mp3', 404)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    useAppStore.getState().removeQueueTrack(1, 0)
    pendingAnswer('/music/gone.mp3').give()
    await flushMicrotasks()

    expect(useAppStore.getState().notices).toEqual([])
    expect(useAppStore.getState().trackErrors).toEqual({})
  })

  it('Stop pressed while the reason is looked up does not hide the failure', async () => {
    holdAnswers = true
    protocolStatus.set('/music/gone.mp3', 404)
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/gone.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)
    await flushMicrotasks()

    useAppStore.getState().togglePlayStop(1)
    pendingAnswer('/music/gone.mp3').give()
    await flushMicrotasks()

    expect(queue1().playing).toBe(false)
    expect(useAppStore.getState().trackErrors['/music/gone.mp3']).toBe('file not found')
    expect(useAppStore.getState().notices).toHaveLength(1)
  })
})
