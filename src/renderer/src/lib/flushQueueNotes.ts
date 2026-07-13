import { useAppStore } from '../store/appStore'
import type { Channel } from '../../../shared/types/midiEvents'

// Writes a queue's tracks (including any edited notes) back to the playlist it was loaded
// from, if any -- shared by Notes.tsx (on textarea blur) and App.tsx (on window close, to
// catch a note edited but never blurred before quitting).
export async function flushQueueNotes(channel: Channel): Promise<void> {
  const queue = channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2
  if (!queue.loadedPlaylistName) {
    return
  }
  await window.api.writePlaylist(queue.loadedPlaylistName, { tracks: queue.tracks })
}
