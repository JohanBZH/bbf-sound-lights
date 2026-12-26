import { useAppStore } from '../store/appStore'
import type { PlaylistQueueState, PlaylistQueueTrack } from '../store/appStore'
import { getAudioContext } from './audioContext'
import { getChannelVolumeInput } from './audioEngine'
import { errorMessage } from '../lib/reportError'
import { trackName } from '../lib/trackName'
import type { Channel } from '../../../shared/types/midiEvents'

const CHANNELS: Channel[] = [1, 2]

const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg'
}

// A Blob built with no `type` carries an empty MIME type; a blob: URL has no Content-Type
// header of its own to fall back on, so Chromium can't reliably sniff the format and just
// silently refuses to play it (no error, no sound). Setting the right type from the file
// extension is required for playback to work at all.
function mimeTypeForPath(filePath: string): string {
  const extension = filePath.split('.').pop()?.toLowerCase() ?? ''
  return MIME_TYPES_BY_EXTENSION[extension] ?? ''
}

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
// 2. A load is a request that can be overtaken. Reading a file takes time, and the operator
//    can pick another track (or press Stop) meanwhile. Every change of target bumps
//    `loadToken`; a load that resumes and finds a different token has been superseded and
//    drops its result. Results are applied in the order of the requests, never of the answers.
//
// 3. Decide late. Whether to play is read from the store when the file is ready, not captured
//    when the load started. That is the state the operator sees at that moment.
interface ChannelPlayer {
  audio: HTMLAudioElement
  objectUrl: string | null
  // The queue entry the element holds, or is being loaded with. Null: it holds nothing.
  trackId: string | null
  filePath: string | null
  // True once the element's source is the file of `trackId`. False while it is being read,
  // during which the element may still hold (and play) the previous track.
  ready: boolean
  loadToken: number
  // The last play (true) or pause (false) command sent for the current track, so a queue
  // change that does not concern playback (a focus move) sends nothing.
  commanded: boolean | null
  // Set when playback moves on by itself (the track ended, or the one before could not be
  // played), as opposed to the operator choosing a track. Consumed by the load it causes.
  // It decides what a failure does: see failTrack.
  autoAdvance: boolean
  // Same information, kept for the loaded track: the element reports a file it cannot decode
  // asynchronously, after the load has returned.
  loadedAutomatically: boolean
}

let initialized = false
const players: Partial<Record<Channel, ChannelPlayer>> = {}

const queueOf = (channel: Channel): PlaylistQueueState =>
  channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2

const playingTrackOf = (queue: PlaylistQueueState): PlaylistQueueTrack | undefined =>
  queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : undefined

function releaseSource(player: ChannelPlayer): void {
  if (player.objectUrl === null) return
  // removeAttribute + load() empties the element. Assigning `src = ''` would instead make it
  // try to load the page's own URL and raise an error event.
  player.audio.removeAttribute('src')
  player.audio.load()
  // The Blob behind the URL is the whole file in memory: it is only freed once revoked.
  URL.revokeObjectURL(player.objectUrl)
  player.objectUrl = null
}

function unload(player: ChannelPlayer): void {
  player.loadToken++
  player.trackId = null
  player.filePath = null
  player.ready = false
  player.commanded = null
  player.audio.pause()
  releaseSource(player)
}

function describeFailure(error: unknown): string {
  const message = errorMessage(error)
  if (message.includes('ENOENT')) return 'file not found'
  if (message.includes('EACCES') || message.includes('EPERM')) return 'permission denied'
  if (message.includes('EISDIR')) return 'not a file'
  return message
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
  error: unknown,
  automatic: boolean
): void {
  const reason = describeFailure(error)
  console.error(`deck ${channel}: cannot play ${track.filePath}:`, error)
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

function startPlayback(channel: Channel, player: ChannelPlayer): void {
  player.commanded = true
  const token = player.loadToken
  const { trackId, filePath, loadedAutomatically } = player
  // play() resolves once playback has actually started and rejects if it cannot.
  Promise.resolve(player.audio.play()).catch((error: unknown) => {
    // A pause() or a new source arriving before playback started rejects the pending play()
    // with AbortError. That is the normal result of pressing Stop or Next quickly.
    if (isAbortError(error) || token !== player.loadToken) return
    if (trackId === null || filePath === null) return
    failTrack(channel, player, { id: trackId, filePath }, error, loadedAutomatically)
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
 * Track playback (AD-5 is unaffected -- this is a deliberate, separate playback path for
 * full-length songs, using an HTMLAudioElement/MediaElementAudioSourceNode rather than
 * decoding whole into an AudioBuffer like one-shot pad samples).
 *
 * The file's bytes are read via the same main-process readFileBytes IPC call samples use,
 * then handed to the <audio> element as a Blob object URL -- NOT a raw `file://` URL. In
 * dev mode the renderer is served from http://localhost (electron-vite's dev server), and
 * Chromium blocks a `file://` media load from that origin as cross-origin; it fails silently
 * (no thrown error, no music). A Blob URL has no such restriction and matches AD-1 (only the
 * main process touches the filesystem directly).
 */
async function load(
  channel: Channel,
  player: ChannelPlayer,
  track: PlaylistQueueTrack
): Promise<void> {
  const token = ++player.loadToken
  const automatic = player.autoAdvance
  player.autoAdvance = false
  player.trackId = track.id
  player.filePath = track.filePath
  player.ready = false
  player.commanded = null

  let url: string
  try {
    const bytes = await window.api.readFileBytes(track.filePath)
    if (token !== player.loadToken) return // Overtaken while the file was being read.
    url = URL.createObjectURL(new Blob([bytes], { type: mimeTypeForPath(track.filePath) }))
  } catch (error) {
    if (token !== player.loadToken) return
    failTrack(channel, player, track, error, automatic)
    return
  }

  releaseSource(player)
  player.objectUrl = url
  player.audio.src = url
  player.ready = true
  player.loadedAutomatically = automatic
  useAppStore.getState().setTrackPosition(track.filePath, 0)

  // The token matched, so this is still the track the store wants. Whether it should be
  // sounding is read now: Stop may have been pressed while the file was being read.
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
    void load(channel, player, track)
    return
  }

  if (!player.ready) {
    // Its file is still being read, and load() will apply the play state when it is done.
    // Until then the element may still be sounding the previous track: Stop must silence it.
    if (!queue.playing) player.audio.pause()
    return
  }

  applyPlayState(channel, player, queue)
}

function buildChannelPlayer(channel: Channel): ChannelPlayer {
  const ctx = getAudioContext()
  const audio = new Audio()
  const source = ctx.createMediaElementSource(audio)
  const gain = ctx.createGain()
  source.connect(gain)

  const destination = getChannelVolumeInput(channel)
  if (destination) {
    gain.connect(destination)
  }

  const player: ChannelPlayer = {
    audio,
    objectUrl: null,
    trackId: null,
    filePath: null,
    ready: false,
    loadToken: 0,
    commanded: null,
    autoAdvance: false,
    loadedAutomatically: false
  }

  // Every handler first checks `ready`: while the next track is being read, the element still
  // holds the previous one, and its events must not be credited to the new track.

  audio.onended = () => {
    if (!player.ready) return
    if (queueOf(channel).repeatMode !== 'track') {
      // Lets the store pick what comes next. If that is another track, the load it triggers
      // (synchronously, through the subscription below) takes the autoAdvance flag.
      player.autoAdvance = true
      useAppStore.getState().queueTrackEnded(channel)
      player.autoAdvance = false
    }
    // If the store still wants this very track playing, nothing changed that reconcile could
    // act on, so it is restarted here. Two cases: repeat-track, and repeat-queue on a queue of
    // one track (the "next" track is the same one).
    const queue = queueOf(channel)
    const track = playingTrackOf(queue)
    if (queue.playing && track?.id === player.trackId && player.ready) {
      audio.currentTime = 0
      startPlayback(channel, player)
    }
  }
  audio.onloadedmetadata = () => {
    if (!player.ready || player.filePath === null) return
    const store = useAppStore.getState()
    store.setTrackDuration(player.filePath, audio.duration)
    // The element could read the file: whatever was wrong with it before no longer is.
    store.setTrackErrors({ [player.filePath]: null })
  }
  audio.ontimeupdate = () => {
    if (!player.ready || player.filePath === null) return
    useAppStore.getState().setTrackPosition(player.filePath, audio.currentTime)
  }
  // The bytes were read, but they are not audio the element can decode (a renamed text file,
  // a codec Chromium does not ship, a truncated download).
  audio.onerror = () => {
    if (!player.ready || player.trackId === null || player.filePath === null) return
    failTrack(
      channel,
      player,
      { id: player.trackId, filePath: player.filePath },
      new Error('not a playable audio file'),
      player.loadedAutomatically
    )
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
  // Not while a track is being read: the element still holds the previous one.
  if (player?.ready) {
    player.audio.currentTime = seconds
  }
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
