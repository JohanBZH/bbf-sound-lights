// Epic 5 (Soundcheck). Shared between main (meter service, vote files), preload and renderer.

export type InputDeviceKind = 'usb' | 'internal'

export interface InputDeviceInfo {
  // Stable identity: the PipeWire/PulseAudio source name (never a USB port or card index).
  id: string
  // Human-readable description; Chromium shows the same string as the device label.
  name: string
  kind: InputDeviceKind
}

export interface ScaleRange {
  // dBFS shown as score 0 (clamped below).
  bottomDbfs: number
  // dBFS shown as score 100 (not clamped above: a louder crowd scores > 100).
  topDbfs: number
}

export interface SoundcheckSettings {
  device: InputDeviceKind
  scale: ScaleRange
}

// Defaults from the 2026-10-19 spike: the Nor-Tec reads about -47 dBFS in a quiet room, and a
// crowd's 2 s energy average sits well below its peaks. A hypothesis to retune after the first
// real event, not a measurement of a crowd.
export const DEFAULT_SOUNDCHECK_SETTINGS: SoundcheckSettings = {
  device: 'usb',
  scale: { bottomDbfs: -50, topDbfs: -10 }
}

export type MeterState = 'starting' | 'running' | 'unavailable'

export interface MeterStatus {
  state: MeterState
  preferred: InputDeviceKind
  // The device actually measured, null when none could be opened.
  activeDevice: InputDeviceInfo | null
  // True when USB was preferred but Internal is in use.
  fallback: boolean
  error: string | null
}

export interface LevelReport {
  // Current 2 s energy average, null during the first 2 s after the meter starts.
  windowDbfs: number | null
  takeActive: boolean
  // Max 2 s level in the running take, null until the take is 2 s old.
  takeMaxDbfs: number | null
  takeElapsedMs: number
  takeClipped: boolean
  // Any sample at full scale since the previous report (0.5 s).
  clippedRecently: boolean
}

export interface TakeResult {
  // null when the take was shorter than one complete 2 s window ("too short").
  maxDbfs: number | null
  durationMs: number
  clipped: boolean
  device: InputDeviceInfo | null
}

export interface VoteTake {
  maxDbfs: number
  durationMs: number
  clipped: boolean
  deviceKind: InputDeviceKind | null
  deviceName: string | null
  recordedAt: string
}

export interface Vote {
  // Filename-safe creation timestamp, also the file name under userData/votes/.
  id: string
  createdAt: string
  // Snapshot of the settings' scale when the vote was created (FR23).
  scale: ScaleRange
  // Optional for votes saved before editable display labels existed; fallback is "1".."N".
  labels?: string[]
  // One slot per take, labelled by position + 1; null = not recorded yet.
  takes: (VoteTake | null)[]
}

// One option on the audience screen: its name and how full its bar is.
export interface VoteDisplayBar {
  label: string
  // 0 to 1. null: this option has not been heard yet.
  level: number | null
}

// Audience-facing projection window. Pushed from the operator window to the main process,
// which caches the latest state and relays it to the display window.
//
// The public is asked to choose between options, not to elect a winner: no phase carries a
// score, and a result too close to tell apart is its own outcome ('shared'), not a win by a
// hair.
export type VoteDisplayState =
  // The options are announced.
  | { phase: 'ready'; labels: string[] }
  // The public is being listened to for one option.
  | { phase: 'recording'; takeNumber: number; label: string }
  // That option was heard: its bar joins the others, for a few seconds.
  | { phase: 'heard'; takeNumber: number; bars: VoteDisplayBar[] }
  // Every option was heard and one stands out.
  | { phase: 'choice'; takeNumber: number; bars: VoteDisplayBar[] }
  // Every option was heard and the loudest ones cannot be told apart.
  | { phase: 'shared'; takeNumbers: number[]; bars: VoteDisplayBar[] }
