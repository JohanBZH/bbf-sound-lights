import { useAppStore, type PlaylistQueueState } from '../store/appStore'
import { reportError } from '../lib/reportError'
import type { Channel } from '../../../shared/types/midiEvents'

// Everything that touches saved playlists goes through here. The rule it implements:
//
// - A deck's queue may be "bound" to a saved playlist (it was loaded from it, or saved as it).
// - While bound, editing a note is saved automatically. Nothing else is.
// - Adding, removing, moving and sorting tracks only change the deck (those are plain store
//   actions, they do not come through here). The Save button writes the deck's whole list as
//   it is: under the same name to replace the playlist, under another name to create a new one.
//
// The note is sent as a patch ("set the note of entry X"), not as the deck's whole list. That
// is what keeps the two halves of the rule apart: a deck that had tracks removed or moved can
// still save a note without those changes reaching the file.
//
// Same shape as soundcheckController: plain functions the UI calls, which update the store
// and talk to the main process. Failures are reported to the operator, never thrown at the
// component.

const queueOf = (channel: Channel): PlaylistQueueState =>
  channel === 1 ? useAppStore.getState().queue1 : useAppStore.getState().queue2

// --- Notes -----------------------------------------------------------------------------------

// A note is saved this long after the last keystroke (and at once when the field loses focus
// or the window closes). Saving on every keystroke would be one file write per character.
export const NOTE_SAVE_DELAY_MS = 600

interface PendingNote {
  playlistName: string
  trackId: string
  note: string
  timer: ReturnType<typeof setTimeout>
}

// Keyed by playlist and entry, not by deck: the note belongs to the playlist entry, and it
// must still be saved if the deck loads something else before the delay runs out.
const pendingNotes = new Map<string, PendingNote>()

const pendingKey = (playlistName: string, trackId: string): string => `${playlistName}\n${trackId}`

function sendNote({ playlistName, trackId, note }: PendingNote): Promise<void> {
  return window.api
    .setPlaylistTrackNote(playlistName, trackId, note)
    .catch((error: unknown) => reportError('Could not save the note', error))
}

export function editTrackNote(channel: Channel, index: number, note: string): void {
  const queue = queueOf(channel)
  const track = queue.tracks[index]
  if (!track) return

  useAppStore.getState().setTrackNote(channel, index, note)

  const playlistName = queue.loadedPlaylistName
  if (playlistName === null) return // An ad hoc queue: the note lives in the deck until Save.

  const key = pendingKey(playlistName, track.id)
  const previous = pendingNotes.get(key)
  if (previous) clearTimeout(previous.timer)
  const pending: PendingNote = {
    playlistName,
    trackId: track.id,
    note,
    timer: setTimeout(() => {
      pendingNotes.delete(key)
      void sendNote(pending)
    }, NOTE_SAVE_DELAY_MS)
  }
  pendingNotes.set(key, pending)
}

/** Sends every note still waiting for its delay (only those of one playlist, if given). */
export function flushPendingNoteSaves(playlistName?: string): Promise<void> {
  const sends: Promise<void>[] = []
  for (const [key, pending] of pendingNotes) {
    if (playlistName !== undefined && pending.playlistName !== playlistName) continue
    clearTimeout(pending.timer)
    pendingNotes.delete(key)
    sends.push(sendNote(pending))
  }
  return Promise.all(sends).then(() => undefined)
}

function dropPendingNoteSaves(playlistName: string): void {
  for (const [key, pending] of pendingNotes) {
    if (pending.playlistName !== playlistName) continue
    clearTimeout(pending.timer)
    pendingNotes.delete(key)
  }
}

// --- Load, save, rename, delete ----------------------------------------------------------------

const MISSING_FILE = 'File not found'

// --- "Played" marks ---------------------------------------------------------------------------

// Playlist A's ticks: which tracks have been played tonight. Only a hand ever sets one. They
// are saved like notes, as a patch on the saved playlist, but at once: a tick is one click,
// with nothing to wait for. In an ad hoc queue they live in the deck until Save.

export function setTrackPlayed(channel: Channel, index: number, played: boolean): void {
  const queue = queueOf(channel)
  const track = queue.tracks[index]
  if (track === undefined) return
  useAppStore.getState().setTrackPlayed(channel, index, played)
  if (queue.loadedPlaylistName === null) return
  void window.api
    .setPlaylistTrackPlayed(queue.loadedPlaylistName, track.id, played)
    .catch((error: unknown) => reportError('Could not save the played mark', error))
}

/** Unticks every track of the deck, for a new show. */
export function clearPlayedMarks(channel: Channel): void {
  const { loadedPlaylistName } = queueOf(channel)
  useAppStore.getState().clearPlayedMarks(channel)
  if (loadedPlaylistName === null) return
  void window.api
    .clearPlaylistPlayed(loadedPlaylistName)
    .catch((error: unknown) => reportError('Could not clear the played marks', error))
}

/**
 * Asks which of these files cannot be read and flags them in the store, so a missing track is
 * visible in the list before its turn comes. A convenience: if the check itself fails, the
 * track player still reports the problem when it tries to play the file.
 */
export async function checkTrackFiles(filePaths: string[], listName: string): Promise<void> {
  if (filePaths.length === 0) return
  try {
    const missing = new Set(await window.api.findMissingFiles(filePaths))
    const store = useAppStore.getState()
    store.setTrackErrors(
      Object.fromEntries(
        filePaths.map((filePath) => [filePath, missing.has(filePath) ? MISSING_FILE : null])
      )
    )
    if (missing.size > 0) {
      store.pushNotice({
        kind: 'warning',
        key: `missing-files:${listName}`,
        message:
          missing.size === 1
            ? `1 track of "${listName}" was not found on disk.`
            : `${missing.size} tracks of "${listName}" were not found on disk.`
      })
    }
  } catch (error) {
    console.warn('could not check the playlist files:', error)
  }
}

export async function loadPlaylistIntoDeck(channel: Channel, name: string): Promise<void> {
  try {
    // A note typed a moment ago (possibly on the other deck) must be in the file we read.
    await flushPendingNoteSaves(name)
    const playlist = await window.api.readPlaylist(name)
    if (!playlist) {
      const store = useAppStore.getState()
      store.pushNotice({ kind: 'error', message: `The playlist "${name}" no longer exists.` })
      store.refreshPlaylistLibrary()
      return
    }
    useAppStore.getState().loadQueueTracks(channel, playlist.tracks, name)
    void checkTrackFiles(
      playlist.tracks.map((track) => track.filePath),
      name
    )
  } catch (error) {
    reportError(`Could not load the playlist "${name}"`, error)
  }
}

export type SaveOutcome = 'saved' | 'name-taken' | 'failed'

/**
 * Writes a deck's whole queue as the playlist `name` and binds the deck to it.
 *
 * Saving under the name the deck is already bound to replaces that playlist: that is what
 * keeping the name means, so it is not questioned. Any other name that already exists returns
 * 'name-taken' unless `overwrite` is set, so the caller can ask first.
 */
export async function saveQueueAsPlaylist(
  channel: Channel,
  name: string,
  overwrite = false
): Promise<SaveOutcome> {
  try {
    if (!overwrite && name !== queueOf(channel).loadedPlaylistName) {
      const existing = await window.api.listPlaylists()
      if (existing.includes(name)) return 'name-taken'
    }
    // The full list written below already carries every note. Sending the waiting patches
    // first only makes sure none of them lands after it with an older text.
    await flushPendingNoteSaves(name)
    await window.api.writePlaylist(name, { tracks: queueOf(channel).tracks })
    const store = useAppStore.getState()
    store.queueSaved(channel, name)
    store.refreshPlaylistLibrary()
    return 'saved'
  } catch (error) {
    reportError('Could not save the playlist', error)
    return 'failed'
  }
}

export type RenameOutcome = 'renamed' | 'name-taken' | 'failed'

export async function renameSavedPlaylist(
  from: string,
  to: string,
  overwrite = false
): Promise<RenameOutcome> {
  if (from === to) return 'renamed'
  try {
    if (!overwrite && (await window.api.listPlaylists()).includes(to)) return 'name-taken'
    await flushPendingNoteSaves(from)
    dropPendingNoteSaves(to) // Notes for a playlist that is about to be replaced.
    await window.api.renamePlaylist(from, to, overwrite)
    const store = useAppStore.getState()
    store.playlistRenamed(from, to)
    store.refreshPlaylistLibrary()
    return 'renamed'
  } catch (error) {
    reportError(`Could not rename the playlist "${from}"`, error)
    useAppStore.getState().refreshPlaylistLibrary()
    return 'failed'
  }
}

export async function deleteSavedPlaylist(name: string): Promise<boolean> {
  try {
    dropPendingNoteSaves(name)
    await window.api.deletePlaylist(name)
    const store = useAppStore.getState()
    // Decks bound to it keep their tracks and become ad hoc queues: nothing they do from now
    // on can bring the file back, short of an explicit Save.
    store.playlistDeleted(name)
    store.refreshPlaylistLibrary()
    return true
  } catch (error) {
    reportError(`Could not delete the playlist "${name}"`, error)
    return false
  }
}
