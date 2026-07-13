export interface PlaylistTrackEntry {
  filePath: string
  // Scoped to this (playlist, track) pairing -- the same file can carry a different note in
  // a different playlist. See PlaylistQueueTrack in appStore.ts for the in-memory counterpart.
  note?: string
}

export interface Playlist {
  tracks: PlaylistTrackEntry[]
}
