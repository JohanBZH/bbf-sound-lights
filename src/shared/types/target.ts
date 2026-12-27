// "Cible": the public is shown a gauge with its own volume and a target band, and tries to
// hold its volume inside the band. Shared between main (settings file), preload and renderer.

export interface TargetSettings {
  // Middle of the target band, on the 0 to 100 scale of the sound meter.
  centre: number
  // Full width of the band, in points of the same scale.
  width: number
  // First period: the public sees the gauge and looks for the right volume. 0 skips it.
  practiceSeconds: number
  // Second period: the one that is measured.
  recordingSeconds: number
  // Share of the recording that must be spent inside the band for the attempt to pass.
  passPercent: number
}

// The width is in points of a scale that spans 40 dB by default: 15 points are 6 dB, so the
// band forgives 3 dB either way. A hypothesis to retune once a real crowd has tried it.
export const DEFAULT_TARGET_SETTINGS: TargetSettings = {
  centre: 60,
  width: 15,
  practiceSeconds: 15,
  recordingSeconds: 10,
  passPercent: 60
}

// Between the two periods. Not a setting: long enough to be read, short enough to keep the
// volume the public has just found.
export const TARGET_COUNTDOWN_SECONDS = 3

export interface TargetResult {
  // Share of the recording spent inside the band, as a whole number: what is shown is what
  // is judged.
  percent: number
  passPercent: number
  passed: boolean
}

// Outside the band the gauge turns from green to red, through yellow and orange. This is how
// far from the band's edge it is fully red, in points of the scale: 8 points are 3.2 dB on the
// default scale, a difference a room hears clearly.
export const TARGET_FADE_POINTS = 8

// What the gauge shows. Positions go from 0 (the quiet end) to 1 (the loud end).
export interface TargetGauge {
  // null: no level to show (before the attempt, or no measurement yet).
  level: number | null
  low: number
  high: number
  inside: boolean
  // How far the level is from the band: 0 inside it, 1 at TARGET_FADE_POINTS from its nearest
  // edge and beyond. It sets the gauge's colour. 0 when there is no level.
  heat: number
}

export type TargetDisplayState =
  // The gauge and its band, waiting.
  | { phase: 'target-ready'; gauge: TargetGauge }
  // The public looks for the right volume. Nothing is measured yet.
  | { phase: 'target-practice'; gauge: TargetGauge; durationMs: number }
  | { phase: 'target-countdown'; gauge: TargetGauge; secondsLeft: number }
  // The measured period.
  | { phase: 'target-recording'; gauge: TargetGauge; durationMs: number }
  // A yes or a no. The share of time behind it stays with the operator.
  | { phase: 'target-result'; passed: boolean }
