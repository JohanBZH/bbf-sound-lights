export interface PlaylistTrackEntry {
  // Identity of this entry inside its playlist. It is what lets a note edit or a reorder be
  // applied to the saved file as a small patch ("set the note of entry X") instead of
  // rewriting the whole list, and what lets two decks holding the same playlist agree on
  // which entry they mean. Optional only because files saved before ids existed have none:
  // the main process assigns and persists them on first read (see playlistStore.ts).
  id?: string
  filePath: string
  // Scoped to this (playlist, track) pairing -- the same file can carry a different note in
  // a different playlist. See PlaylistQueueTrack in appStore.ts for the in-memory counterpart.
  note?: string
}

export interface Playlist {
  tracks: PlaylistTrackEntry[]
}
