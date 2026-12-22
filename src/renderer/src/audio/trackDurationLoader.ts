import { useAppStore } from '../store/appStore'
import type { AppState } from '../store/appStore'

let initialized = false

// Paths with a getTrackDurations call already in flight or answered. Without this, every
// store change between the request and its answer (focus moves, position ticks) would fire
// a duplicate request, and a file the main process can't parse would be re-asked forever.
const requested = new Set<string>()

function requestMissingDurations(state: AppState): void {
  const missing = new Set<string>()
  for (const track of [...state.queue1.tracks, ...state.queue2.tracks]) {
    if (!(track.filePath in state.trackDurations) && !requested.has(track.filePath)) {
      missing.add(track.filePath)
    }
  }
  if (missing.size === 0) return

  const filePaths = [...missing]
  filePaths.forEach((filePath) => requested.add(filePath))

  window.api
    .getTrackDurations(filePaths)
    .then((durations) => {
      // Merge, never overwrite: if a track started playing meanwhile, the <audio> element's
      // loadedmetadata value is what the seek bar works against, so it wins.
      const current = useAppStore.getState().trackDurations
      const fresh = Object.fromEntries(
        Object.entries(durations).filter(([filePath]) => !(filePath in current))
      )
      if (Object.keys(fresh).length > 0) {
        useAppStore.getState().setTrackDurations(fresh)
      }
    })
    .catch(() => {
      // The whole IPC call failed (not just one file): allow a later queue change to retry.
      filePaths.forEach((filePath) => requested.delete(filePath))
    })
}

/**
 * Pre-fetches durations for every track sitting in either deck's queue, so the playlist
 * panel shows per-track and total durations as soon as a playlist is loaded, not only once
 * each track has been played. Durations come from the main process reading file headers;
 * trackPlayer's loadedmetadata handler still records the playback element's own value.
 */
export function initTrackDurationLoader(): void {
  if (initialized) return
  initialized = true

  useAppStore.subscribe((state, prevState) => {
    if (
      state.queue1.tracks === prevState.queue1.tracks &&
      state.queue2.tracks === prevState.queue2.tracks
    ) {
      return
    }
    requestMissingDurations(state)
  })
  requestMissingDurations(useAppStore.getState())
}
