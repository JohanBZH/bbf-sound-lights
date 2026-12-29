// "Ambiance": the audience screen shows a background and nothing else, between two moments
// of play: a picture, an animation, or the bare stone. Shared between main (settings file),
// preload and renderer.

// How a background that does not have the screen's proportions is placed on it.
// - cover: it fills the screen, and what does not fit is cut off at the edges
// - contain: it is shown whole, with black bars on two sides
export type AmbientFit = 'cover' | 'contain'

export interface AmbientItem {
  id: string
  // Where the file is on this machine. The file is not copied: like a playlist's tracks, a
  // background that is moved or deleted is missing until it is added again.
  path: string
}

export interface AmbientSettings {
  items: AmbientItem[]
  // The background to show. null: the stone alone.
  selectedId: string | null
  fit: AmbientFit
  // A line shown in the middle of the screen, over the background. Absent: no text.
  text?: string
}

export const DEFAULT_AMBIENT_SETTINGS: AmbientSettings = {
  items: [],
  selectedId: null,
  fit: 'cover'
}

// What the audience window is asked to show. `path` null: the stone alone.
export interface AmbientDisplayState {
  phase: 'ambient'
  path: string | null
  fit: AmbientFit
  // Absent: the background alone.
  text?: string
}
