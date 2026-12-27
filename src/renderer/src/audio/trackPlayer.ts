import { useAppStore } from '../store/appStore'
import type { PlaylistQueueState, PlaylistQueueTrack } from '../store/appStore'
import { getAudioContext } from './audioContext'
import { getChannelVolumeInput } from './audioEngine'
import { errorMessage } from '../lib/reportError'
import { trackName } from '../lib/trackName'
import { mediaUrlForPath } from '../../../shared/mediaUrl'
import type { Channel } from '../../../shared/types/midiEvents'

const CHANNELS: Channel[] = [1, 2]

// The store says what should be happening: which queue entry is "the playing track" and
// whether it should be sounding. Each deck has one <audio> element, and this module's job is
// to make that element match. It does so by reconciling: after any change to a queue, compare
// what the store wants with what the element holds, and issue only the commands that close
// the gap. Three rules keep that correct:
//
// 1. Identity, not position. The element is tied to a queue entry's id. Sorting, reordering
//    or removing other tracks changes the playing track's index but not its id, so nothing is
//    reloaded and playback is not interrupted.
//
// 2. The element reads the file, this module does not. Loading a track is giving the element
//    a URL (see load). That is immediate whatever the track's length, so there is no "being
//    loaded" state to manage: the element fetches what it needs as it plays.
//
// 3. An answer that comes late is checked before it is believed. Two things answer after the
//    fact: the promise of play(), and the reason a file failed. The operator may have picked
//    another track meanwhile. Every change of source bumps `loadToken`; an answer that finds
//    another token is about a source the element no longer holds, and is dropped.
interface ChannelPlayer {
  audio: HTMLAudioElement
  // The queue entry whose file the element holds. Null: it holds nothing.
  trackId: string | null
  filePath: string | null
  loadToken: number
  // The last play (true) or pause (false) command sent for the current track, so a queue
  // change that does not concern playback (a focus move) sends nothing.
  commanded: boolean | null
  // Set when playback moves on by itself (the track ended, or the one before could not be
  // played), as opposed to the operator choosing a track. Consumed by the load it causes.
  // It decides what a failure does: see failTrack.
  autoAdvance: boolean
  // Same information, kept for the loaded track: a failure is reported after the load.
  loadedAutomatically: boolean
  // The load whose failure is already being looked into. The element reports one failure
  // twice (an error event, and the rejected promise of play()): the second is dropped.
  failureOfLoad: number | null
}

let initialized = false
const players: Partial<Record<Channel, ChannelPlayer>> = {}

const queueOf = (channel: Channel): PlaylistQueueState =>
  channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2

const playingTrackOf = (queue: PlaylistQueueState): PlaylistQueueTrack | undefined =>
  queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : undefined

function unload(player: ChannelPlayer): void {
  player.loadToken++
  player.trackId = null
  player.filePath = null
  player.commanded = null
  player.audio.pause()
  // removeAttribute + load() empties the element, which also ends its request for the file.
  // Assigning `src = ''` would instead make it try to load the page's own URL and raise an
  // error event.
  player.audio.removeAttribute('src')
  player.audio.load()
}

const NOT_PLAYABLE = 'not a playable audio file'

// What the media protocol answers for a file it cannot serve, in the operator's words.
// Null: it can serve the file, so the problem is not there.
function reasonForStatus(status: number): string | null {
  if (status >= 200 && status < 300) return null
  if (status === 404) return 'file not found'
  if (status === 403) return 'permission denied'
  if (status === 415) return 'not a supported audio format'
  return 'cannot be read'
}

/**
 * Why can the element not get this file? It does not say: a missing file, a text file and a
 * drive unplugged in the middle of a track all raise the same error. The protocol that serves
 * the file knows, so it is asked about the same URL with a HEAD request ("answer as you
 * would, without the content") and its status is the reason.
 */
async function reasonFileCannotBeServed(filePath: string): Promise<string | null> {
  try {
    const response = await fetch(mediaUrlForPath(filePath), { method: 'HEAD' })
    return reasonForStatus(response.status)
  } catch {
    return 'cannot be read'
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

/**
 * The track cannot be played. What happens next depends on how playback got to it:
 *
 * - The operator chose it (Play, double-click, Next): stop there and say why. Jumping to some
 *   other track they did not ask for would be worse than silence. Play again retries.
 * - Playback reached it by itself (the previous track ended, or failed in turn): move on to
 *   the next one, so a single missing file does not end the music. queueTrackFailed never
 *   wraps around, so a queue where every file is unreadable (a drive unplugged) stops at its
 *   end instead of spinning.
 */
function failTrack(
  channel: Channel,
  player: ChannelPlayer,
  track: { id: string; filePath: string },
  reason: string,
  automatic: boolean
): void {
  unload(player)

  const store = useAppStore.getState()
  store.setTrackErrors({ [track.filePath]: reason })
  store.pushNotice({
    kind: 'error',
    key: `track-failed:${channel}`,
    message: `Deck ${channel === 1 ? 'A' : 'B'}: cannot play "${trackName(track.filePath)}" (${reason}).`
  })

  player.autoAdvance = automatic
  store.queueTrackFailed(channel, track.id, automatic)
  player.autoAdvance = false
}

/**
 * The element could not play the track it holds. Finds out why, then hands over to failTrack.
 * `otherwise` is the reason given when the file turns out to be there and readable: the
 * problem is then what is in it, or something that has nothing to do with the file.
 */
function trackFailed(
  channel: Channel,
  player: ChannelPlayer,
  cause: unknown,
  otherwise: string
): void {
  const { trackId, filePath, loadedAutomatically } = player
  if (trackId === null || filePath === null) return
  if (player.failureOfLoad === player.loadToken) return
  const token = player.loadToken
  player.failureOfLoad = token
  console.error(`deck ${channel}: cannot play ${filePath}:`, cause)

  void reasonFileCannotBeServed(filePath).then((reason) => {
    // The operator picked something else while the reason was looked up: this failure is no
    // longer theirs to deal with.
    if (token !== player.loadToken) return
    failTrack(channel, player, { id: trackId, filePath }, reason ?? otherwise, loadedAutomatically)
  })
}

function startPlayback(channel: Channel, player: ChannelPlayer): void {
  player.commanded = true
  const token = player.loadToken
  // play() resolves once playback has actually started and rejects if it cannot.
  Promise.resolve(player.audio.play()).catch((error: unknown) => {
    // A pause() or a new source arriving before playback started rejects the pending play()
    // with AbortError. That is the normal result of pressing Stop or Next quickly.
    if (isAbortError(error) || token !== player.loadToken) return
    // NotSupportedError is how play() says the source could not be loaded.
    const sourceFailed = error instanceof Error && error.name === 'NotSupportedError'
    trackFailed(channel, player, error, sourceFailed ? NOT_PLAYABLE : errorMessage(error))
  })
}

/** Sends the element the play or pause command the store currently asks for, if it changed. */
function applyPlayState(channel: Channel, player: ChannelPlayer, queue: PlaylistQueueState): void {
  if (queue.playing === player.commanded) return
  if (queue.playing) {
    startPlayback(channel, player)
  } else {
    player.commanded = false
    player.audio.pause()
  }
}

/**
 * Gives the element the track's file, as a URL in the app's media scheme.
 *
 * Nothing is read here. The element fetches the file itself, a range of bytes at a time, and
 * the main process answers (src/main/mediaProtocol.ts): a few megabytes ahead of the
 * playhead, never the whole file. A 3-hour track starts as fast as a 3-minute one and costs
 * the same memory. Only the main process touches the filesystem (AD-1), as before.
 *
 * Pad samples are a separate path (AD-5): they are short, decoded whole into an AudioBuffer,
 * and still read through readFileBytes.
 *
 * Not a `file://` URL: in dev mode the page is served from http://localhost, and Chromium
 * blocks a `file://` media load from that origin, silently.
 */
function load(channel: Channel, player: ChannelPlayer, track: PlaylistQueueTrack): void {
  player.loadToken++
  player.loadedAutomatically = player.autoAdvance
  player.autoAdvance = false
  player.trackId = track.id
  player.filePath = track.filePath
  player.commanded = null
  // Setting src also cancels the events still queued for the previous source (it is part of
  // the element's load algorithm), so from here every event is about this track.
  player.audio.src = mediaUrlForPath(track.filePath)
  useAppStore.getState().setTrackPosition(track.filePath, 0)

  applyPlayState(channel, player, queueOf(channel))
}

function reconcile(channel: Channel, player: ChannelPlayer, queue: PlaylistQueueState): void {
  const track = playingTrackOf(queue)

  if (!track || (track.id !== player.trackId && !queue.playing)) {
    // No playing track (it was removed, or the queue was replaced), or a different one that
    // is not meant to sound yet: the element holds nothing until Play asks for it.
    if (player.trackId !== null) unload(player)
    return
  }

  if (track.id !== player.trackId) {
    load(channel, player, track)
    return
  }

  applyPlayState(channel, player, queue)
}

function buildChannelPlayer(channel: Channel): ChannelPlayer {
  const ctx = getAudioContext()
  const audio = new Audio()
  // The element's sound goes through the Web Audio mixer (createMediaElementSource, next
  // line), and Chromium only lets it in when the file was fetched with CORS: the element asks
  // for that here, and the media protocol's answers carry the matching header. Leave this out
  // and nothing fails: the track "plays", its position advances, and the deck is silent. The
  // only trace is a console line, "MediaElementAudioSource outputs zeroes due to CORS access
  // restrictions".
  audio.crossOrigin = 'anonymous'
  const source = ctx.createMediaElementSource(audio)
  const gain = ctx.createGain()
  source.connect(gain)

  const destination = getChannelVolumeInput(channel)
  if (destination) {
    gain.connect(destination)
  }

  const player: ChannelPlayer = {
    audio,
    trackId: null,
    filePath: null,
    loadToken: 0,
    commanded: null,
    autoAdvance: false,
    loadedAutomatically: false,
    failureOfLoad: null
  }

  audio.onended = () => {
    if (player.trackId === null) return
    const endedLoad = player.loadToken
    if (queueOf(channel).repeatMode !== 'track') {
      // Lets the store pick what comes next. If that is another track, the load it triggers
      // (synchronously, through the subscription below) takes the autoAdvance flag.
      player.autoAdvance = true
      useAppStore.getState().queueTrackEnded(channel)
      player.autoAdvance = false
    }
    // If the store still wants the track that just ended to be playing, nothing changed that
    // reconcile could act on, so it is restarted here. Two cases: repeat-track, and
    // repeat-queue on a queue of one track (the "next" track is the same one). An unchanged
    // token is what says the element still holds that track: had the store moved on to
    // another one, its load has just started it, and it must not be started a second time.
    if (player.loadToken === endedLoad && queueOf(channel).playing) {
      audio.currentTime = 0
      startPlayback(channel, player)
    }
  }
  audio.onloadedmetadata = () => {
    if (player.filePath === null) return
    const store = useAppStore.getState()
    store.setTrackDuration(player.filePath, audio.duration)
    // The element could read the file: whatever was wrong with it before no longer is.
    store.setTrackErrors({ [player.filePath]: null })
  }
  audio.ontimeupdate = () => {
    if (player.filePath === null) return
    useAppStore.getState().setTrackPosition(player.filePath, audio.currentTime)
  }
  // The element gave up on its source. Either it could not get the file (missing, not
  // readable, or gone in the middle of the track: a short read glitch it retries by itself),
  // or it got bytes that are not audio it can decode (a renamed text file, a codec Chromium
  // does not ship, a truncated download).
  audio.onerror = () => {
    const cause = new Error(audio.error?.message || 'the audio element reported an error')
    trackFailed(channel, player, cause, NOT_PLAYABLE)
  }

  return player
}

/**
 * Imperative seek, called directly by the UI (the scrubber) rather than routed through the
 * store -- there's no store-worthy "seek to X" state to hold, just a one-shot command, same
 * class of direct call as assignSampleToPad/applyPreset elsewhere in this codebase.
 */
export function seek(channel: Channel, seconds: number): void {
  const player = players[channel]
  if (!player || player.filePath === null) return
  player.audio.currentTime = seconds
  // The position shown moves now, not at the element's next timeupdate. Apart from feeling
  // immediate, this is what makes the seek bar work from the keyboard. The bar is drawn from
  // this position; while it still held the old one, React put the bar back there after each
  // key press, the browser's "change" event then reported that old value, and a second seek
  // undid the first.
  useAppStore.getState().setTrackPosition(player.filePath, seconds)
}

export function initTrackPlayer(): void {
  if (initialized) return
  initialized = true

  players[1] = buildChannelPlayer(1)
  players[2] = buildChannelPlayer(2)

  useAppStore.subscribe((state, prevState) => {
    for (const channel of CHANNELS) {
      const queue = channel === 1 ? state.queue1 : state.queue2
      const prevQueue = channel === 1 ? prevState.queue1 : prevState.queue2
      const player = players[channel]
      if (player && queue !== prevQueue) {
        reconcile(channel, player, queue)
      }
    }
  })
}
