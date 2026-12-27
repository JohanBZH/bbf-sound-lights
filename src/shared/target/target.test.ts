import { describe, expect, it } from 'vitest'
import { DEFAULT_TARGET_SETTINGS, type TargetSettings } from '../types/target'
import {
  bandHeat,
  gaugeOf,
  isInsideBand,
  levelPoints,
  normalizeTargetSettings,
  targetBand,
  targetOutcome
} from './target'

// 40 dB wide: one point is 0.4 dB, -30 dBFS is 50 points.
const SCALE = { bottomDbfs: -50, topDbfs: -10 }
const SETTINGS: TargetSettings = {
  centre: 50,
  width: 20,
  practiceSeconds: 5,
  recordingSeconds: 10,
  passPercent: 60
}

describe('normalizeTargetSettings', () => {
  it('gives the defaults for missing or unusable input', () => {
    expect(normalizeTargetSettings(null)).toEqual(DEFAULT_TARGET_SETTINGS)
    expect(normalizeTargetSettings('nonsense')).toEqual(DEFAULT_TARGET_SETTINGS)
    expect(normalizeTargetSettings({ centre: 'loud', width: NaN, passPercent: Infinity })).toEqual(
      DEFAULT_TARGET_SETTINGS
    )
  })

  it('keeps valid values, field by field', () => {
    expect(normalizeTargetSettings({ ...SETTINGS, width: 'wide' })).toEqual({
      ...SETTINGS,
      width: DEFAULT_TARGET_SETTINGS.width
    })
  })

  it('rounds to whole numbers and brings values back inside their limits', () => {
    expect(
      normalizeTargetSettings({
        centre: 140,
        width: 0,
        practiceSeconds: -3,
        recordingSeconds: 0,
        passPercent: 250
      })
    ).toEqual({ centre: 100, width: 1, practiceSeconds: 0, recordingSeconds: 1, passPercent: 100 })
    expect(normalizeTargetSettings({ ...SETTINGS, centre: 49.6 }).centre).toBe(50)
  })

  it('accepts a practice of 0 seconds, which skips it', () => {
    expect(normalizeTargetSettings({ ...SETTINGS, practiceSeconds: 0 }).practiceSeconds).toBe(0)
  })
})

describe('targetBand', () => {
  it('is centred, half the width on each side', () => {
    expect(targetBand(SETTINGS)).toEqual({ low: 40, high: 60 })
    expect(targetBand({ ...SETTINGS, width: 15 })).toEqual({ low: 42.5, high: 57.5 })
  })

  it('is cut at the ends of the scale', () => {
    expect(targetBand({ ...SETTINGS, centre: 5 })).toEqual({ low: 0, high: 15 })
    expect(targetBand({ ...SETTINGS, centre: 97 })).toEqual({ low: 87, high: 100 })
  })
})

describe('isInsideBand', () => {
  it('includes both edges and nothing beyond', () => {
    const band = { low: 40, high: 60 }
    expect(isInsideBand(40, band)).toBe(true)
    expect(isInsideBand(60, band)).toBe(true)
    expect(isInsideBand(39.9, band)).toBe(false)
    expect(isInsideBand(60.1, band)).toBe(false)
  })
})

describe('levelPoints', () => {
  it('is linear in dB, 0 below the scale and above 100 above it', () => {
    expect(levelPoints(-30, SCALE)).toBe(50)
    expect(levelPoints(-70, SCALE)).toBe(0)
    expect(levelPoints(-6, SCALE)).toBeCloseTo(110)
  })
})

describe('bandHeat', () => {
  const BAND = { low: 40, high: 60 }

  it('is 0 everywhere in the band, edges included', () => {
    expect(bandHeat(40, BAND)).toBe(0)
    expect(bandHeat(50, BAND)).toBe(0)
    expect(bandHeat(60, BAND)).toBe(0)
  })

  it('rises with the distance to the nearest edge, the same on both sides', () => {
    expect(bandHeat(38, BAND)).toBeCloseTo(0.25)
    expect(bandHeat(62, BAND)).toBeCloseTo(0.25)
    expect(bandHeat(64, BAND)).toBeCloseTo(0.5)
  })

  it('is 1 from 8 points away, and no more beyond', () => {
    expect(bandHeat(32, BAND)).toBe(1)
    expect(bandHeat(68, BAND)).toBe(1)
    expect(bandHeat(0, BAND)).toBe(1)
    expect(bandHeat(140, BAND)).toBe(1)
  })
})

describe('gaugeOf', () => {
  it('places the level and the band between 0 and 1', () => {
    expect(gaugeOf(-30, SETTINGS, SCALE)).toEqual({
      level: 0.5,
      low: 0.4,
      high: 0.6,
      inside: true,
      heat: 0
    })
    expect(gaugeOf(-40, SETTINGS, SCALE)).toEqual({
      level: 0.25,
      low: 0.4,
      high: 0.6,
      inside: false,
      heat: 1
    })
  })

  it('has no level and is not inside when nothing is measured', () => {
    expect(gaugeOf(null, SETTINGS, SCALE)).toEqual({
      level: null,
      low: 0.4,
      high: 0.6,
      inside: false,
      heat: 0
    })
  })

  it('stops the needle at the end of the gauge, and a level above the scale is outside', () => {
    // -6 dBFS is 110 points: louder than a band that ends at 100.
    const gauge = gaugeOf(-6, { ...SETTINGS, centre: 95, width: 10 }, SCALE)
    expect(gauge.level).toBe(1)
    expect(gauge.high).toBe(1)
    expect(gauge.inside).toBe(false)
    // Drawn at the edge of the band, and still as far out as it is: 10 points above it.
    expect(gauge.heat).toBe(1)
  })

  it('counts silence as inside a band that starts at the bottom of the scale', () => {
    expect(gaugeOf(-90, { ...SETTINGS, centre: 5, width: 10 }, SCALE).inside).toBe(true)
  })
})

describe('targetOutcome', () => {
  it('passes at the rule and fails below it', () => {
    expect(targetOutcome(60, 100, 60)).toEqual({ percent: 60, passPercent: 60, passed: true })
    expect(targetOutcome(59, 100, 60)).toEqual({ percent: 59, passPercent: 60, passed: false })
    expect(targetOutcome(100, 100, 100)?.passed).toBe(true)
    expect(targetOutcome(0, 100, 1)?.passed).toBe(false)
  })

  it('judges the rounded percentage, the one that is shown', () => {
    // 149 of 250 is 59.6 %: shown as 60 %, so it passes a 60 % rule.
    expect(targetOutcome(149, 250, 60)).toEqual({ percent: 60, passPercent: 60, passed: true })
    // 148 of 250 is 59.2 %: shown as 59 %.
    expect(targetOutcome(148, 250, 60)?.passed).toBe(false)
  })

  it('has no verdict when nothing was measured', () => {
    expect(targetOutcome(0, 0, 60)).toBeNull()
  })
})
