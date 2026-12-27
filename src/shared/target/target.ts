import type { ScaleRange } from '../types/soundcheck'
import {
  DEFAULT_TARGET_SETTINGS,
  TARGET_FADE_POINTS,
  type TargetGauge,
  type TargetResult,
  type TargetSettings
} from '../types/target'
import { dbfsToScore } from '../soundcheck/results'

export const TARGET_LIMITS = {
  centre: { min: 0, max: 100 },
  width: { min: 1, max: 100 },
  practiceSeconds: { min: 0, max: 600 },
  recordingSeconds: { min: 1, max: 600 },
  passPercent: { min: 1, max: 100 }
} as const satisfies Record<keyof TargetSettings, { min: number; max: number }>

/**
 * Accepts anything (a hand-edited file, a renderer payload, a half-typed field) and returns
 * valid settings: whole numbers inside TARGET_LIMITS, the default for a field that is not a
 * number at all.
 */
export function normalizeTargetSettings(raw: unknown): TargetSettings {
  const input = (raw ?? {}) as Partial<Record<keyof TargetSettings, unknown>>
  const settings = { ...DEFAULT_TARGET_SETTINGS }
  for (const key of Object.keys(TARGET_LIMITS) as (keyof TargetSettings)[]) {
    const value = input[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      const { min, max } = TARGET_LIMITS[key]
      settings[key] = Math.min(max, Math.max(min, Math.round(value)))
    }
  }
  return settings
}

export interface TargetBand {
  low: number
  high: number
}

/** The band in points of the scale. A band that reaches past an end of the scale is cut there. */
export function targetBand(settings: TargetSettings): TargetBand {
  return {
    low: Math.max(0, settings.centre - settings.width / 2),
    high: Math.min(100, settings.centre + settings.width / 2)
  }
}

/** Both edges belong to the band. */
export function isInsideBand(points: number, band: TargetBand): boolean {
  return points >= band.low && points <= band.high
}

/**
 * Where a level sits on the scale, in points. Same transform as the vote's scores: linear in
 * dB, 0 for anything below the bottom of the scale, above 100 for anything louder than its
 * top (so a crowd above the scale is outside a band that ends at 100 or below).
 */
export function levelPoints(dbfs: number, scale: ScaleRange): number {
  return dbfsToScore(dbfs, scale)
}

/**
 * How far a level is from the band, from 0 (inside) to 1 (TARGET_FADE_POINTS away or more).
 * Measured on the level itself, not on where the gauge draws it: a crowd louder than the top
 * of the scale is drawn at the top, and is still as far out as it really is.
 */
export function bandHeat(points: number, band: TargetBand): number {
  const away = Math.max(band.low - points, points - band.high, 0)
  return Math.min(1, away / TARGET_FADE_POINTS)
}

/** What the gauge draws for a level (null: none to show). */
export function gaugeOf(
  dbfs: number | null,
  settings: TargetSettings,
  scale: ScaleRange
): TargetGauge {
  const band = targetBand(settings)
  const points = dbfs === null ? null : levelPoints(dbfs, scale)
  return {
    level: points === null ? null : Math.min(1, points / 100),
    low: band.low / 100,
    high: band.high / 100,
    inside: points !== null && isInsideBand(points, band),
    heat: points === null ? 0 : bandHeat(points, band)
  }
}

/**
 * The verdict of a recording: `inside` of its `total` levels were in the band. null when
 * nothing was measured. The share is rounded to a whole percent before it is compared, so
 * the number shown and the verdict can never disagree (59.6 % is shown as 60 % and passes a
 * 60 % rule).
 */
export function targetOutcome(
  inside: number,
  total: number,
  passPercent: number
): TargetResult | null {
  if (total <= 0) return null
  const percent = Math.round((inside / total) * 100)
  return { percent, passPercent, passed: percent >= passPercent }
}
