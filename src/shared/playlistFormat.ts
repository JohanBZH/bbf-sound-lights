import { newId } from './newId'
import type { Playlist, PlaylistTrackEntry } from './types/playlist'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Turns whatever was parsed from disk (or sent by a renderer) into a well-formed playlist:
 * entries without a usable file path are dropped, and every surviving entry gets a unique id.
 * `migrated` says the result differs from the input in a way worth writing back (ids were
 * assigned), which is how old files gain ids the first time they are read.
 *
 * Throws when the top level is not a playlist at all: that is a damaged file, not an old one.
 */
export function normalizePlaylist(raw: unknown): { playlist: Playlist; migrated: boolean } {
  if (!isRecord(raw) || !Array.isArray(raw.tracks)) {
    throw new Error('not a playlist')
  }

  let migrated = false
  const seen = new Set<string>()
  const tracks: PlaylistTrackEntry[] = []
  for (const entry of raw.tracks) {
    if (!isRecord(entry) || typeof entry.filePath !== 'string' || entry.filePath === '') {
      continue
    }
    let id = typeof entry.id === 'string' && entry.id !== '' ? entry.id : null
    if (id === null || seen.has(id)) {
      id = newId()
      migrated = true
    }
    seen.add(id)
    const track: PlaylistTrackEntry = { id, filePath: entry.filePath }
    if (typeof entry.note === 'string' && entry.note !== '') {
      track.note = entry.note
    }
    if (entry.played === true) {
      track.played = true
    }
    tracks.push(track)
  }
  return { playlist: { tracks }, migrated }
}

/** Sets (or, with an empty string, clears) one entry's note. Returns null if nothing changes. */
export function setSavedTrackNote(
  saved: PlaylistTrackEntry[],
  trackId: string,
  note: string
): PlaylistTrackEntry[] | null {
  const index = saved.findIndex((entry) => entry.id === trackId)
  if (index === -1 || (saved[index].note ?? '') === note) {
    return null
  }
  const updated: PlaylistTrackEntry = { ...saved[index] }
  if (note === '') {
    delete updated.note
  } else {
    updated.note = note
  }
  return saved.map((entry, i) => (i === index ? updated : entry))
}

/** Ticks or unticks one entry's "played" mark. Returns null if nothing changes. */
export function setSavedTrackPlayed(
  saved: PlaylistTrackEntry[],
  trackId: string,
  played: boolean
): PlaylistTrackEntry[] | null {
  const index = saved.findIndex((entry) => entry.id === trackId)
  if (index === -1 || (saved[index].played === true) === played) {
    return null
  }
  const updated: PlaylistTrackEntry = { ...saved[index] }
  if (played) {
    updated.played = true
  } else {
    delete updated.played
  }
  return saved.map((entry, i) => (i === index ? updated : entry))
}

/** Unticks every entry, for a new show. Returns null if none was ticked. */
export function clearSavedPlayed(saved: PlaylistTrackEntry[]): PlaylistTrackEntry[] | null {
  if (!saved.some((entry) => entry.played === true)) {
    return null
  }
  return saved.map((entry) => {
    if (entry.played !== true) return entry
    const cleared: PlaylistTrackEntry = { ...entry }
    delete cleared.played
    return cleared
  })
}
