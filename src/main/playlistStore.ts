import type { Playlist } from '../shared/types/playlist'
import {
  clearSavedPlayed,
  normalizePlaylist,
  setSavedTrackNote,
  setSavedTrackPlayed
} from '../shared/playlistFormat'
import { createNamedJsonStore } from './namedJsonStore'

// Playlists are JSON files under userData/playlists/. See namedJsonStore.ts for what every
// operation guarantees (safe names, atomic writes, one operation at a time per file).

const store = createNamedJsonStore<Playlist>({
  kind: 'playlist',
  normalize: (raw) => {
    const { playlist, migrated } = normalizePlaylist(raw)
    return { value: playlist, migrated }
  }
})

/** Replaces the whole playlist. This is what the Save button does. */
export const writePlaylist = store.write
/** Every entry comes back with an id; a file saved before ids existed gains them here. */
export const readPlaylist = store.read
export const deletePlaylist = store.remove
export const listPlaylists = store.list
export const renamePlaylist = store.rename

// The one automatic edit: a note. It is a patch applied to the saved file, never a rewrite
// from a deck's copy of the list: a deck may have had tracks added, removed or moved without
// saving. A patch touches only what the user actually edited, and does nothing if the
// playlist or the entry is gone.

export function setPlaylistTrackNote(
  playlistsDir: string,
  name: string,
  trackId: string,
  note: string
): Promise<void> {
  return store.update(playlistsDir, name, (playlist) => {
    const tracks = setSavedTrackNote(playlist.tracks, trackId, note)
    return tracks ? { tracks } : null
  })
}

// The "played" marks of Playlist A are saved the same way and for the same reason: a tick is
// a patch on one entry, and never carries the deck's unsaved additions or removals with it.

export function setPlaylistTrackPlayed(
  playlistsDir: string,
  name: string,
  trackId: string,
  played: boolean
): Promise<void> {
  return store.update(playlistsDir, name, (playlist) => {
    const tracks = setSavedTrackPlayed(playlist.tracks, trackId, played)
    return tracks ? { tracks } : null
  })
}

export function clearPlaylistPlayed(playlistsDir: string, name: string): Promise<void> {
  return store.update(playlistsDir, name, (playlist) => {
    const tracks = clearSavedPlayed(playlist.tracks)
    return tracks ? { tracks } : null
  })
}
