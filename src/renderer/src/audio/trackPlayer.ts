import { useAppStore } from '../store/appStore'
import type { PlaylistQueueState } from '../store/appStore'
import { getAudioContext } from './audioContext'
import { getChannelVolumeInput } from './audioEngine'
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

interface ChannelPlayer {
  audio: HTMLAudioElement
  loadedFilePath: string | null
  objectUrl: string | null
}

let initialized = false
const players: Partial<Record<Channel, ChannelPlayer>> = {}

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

  const player: ChannelPlayer = { audio, loadedFilePath: null, objectUrl: null }

  audio.onended = () => {
    // repeat-track restarts the SAME track, so playingIndex never changes -- initTrackPlayer's
    // subscribe callback below only reloads on a playingIndex/playing diff, so it would never
    // notice a same-index "restart" if this went through queueTrackEnded. Handled directly
    // here instead; repeat-queue wraparound is handled inside queueTrackEnded itself.
    const queue = channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2
    if (queue.repeatMode === 'track') {
      audio.currentTime = 0
      void audio.play()
      return
    }
    useAppStore.getState().queueTrackEnded(channel)
  }
  audio.onloadedmetadata = () => {
    if (player.loadedFilePath) {
      useAppStore.getState().setTrackDuration(player.loadedFilePath, audio.duration)
    }
  }
  audio.ontimeupdate = () => {
    if (player.loadedFilePath) {
      useAppStore.getState().setTrackPosition(player.loadedFilePath, audio.currentTime)
    }
  }

  return player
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
async function loadTrack(
  player: ChannelPlayer,
  filePath: string,
  autoplay: boolean
): Promise<void> {
  const bytes = await window.api.readFileBytes(filePath)
  const blob = new Blob([bytes], { type: mimeTypeForPath(filePath) })
  const url = URL.createObjectURL(blob)

  if (player.objectUrl) {
    URL.revokeObjectURL(player.objectUrl)
  }
  player.objectUrl = url
  player.loadedFilePath = filePath
  player.audio.src = url

  if (autoplay) {
    void player.audio.play()
  }
}

/**
 * Imperative seek, called directly by the UI (the scrubber) rather than routed through the
 * store -- there's no store-worthy "seek to X" state to hold, just a one-shot command, same
 * class of direct call as assignSampleToPad/applyPreset elsewhere in this codebase.
 */
export function seek(channel: Channel, seconds: number): void {
  const player = players[channel]
  if (player) {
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
      const queue: PlaylistQueueState = channel === 1 ? state.queue1 : state.queue2
      const prevQueue: PlaylistQueueState = channel === 1 ? prevState.queue1 : prevState.queue2
      const player = players[channel]
      if (!player) continue

      if (queue.playingIndex !== prevQueue.playingIndex) {
        const track = queue.playingIndex !== null ? queue.tracks[queue.playingIndex] : null
        if (track) {
          void loadTrack(player, track.filePath, queue.playing)
        } else {
          player.audio.pause()
        }
      } else if (queue.playing !== prevQueue.playing) {
        if (queue.playing) {
          void player.audio.play()
        } else {
          player.audio.pause()
        }
      }
    }
  })
}
