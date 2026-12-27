import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'
import { initialTargetState, isTargetRunning, type TargetState } from './targetSlice'
import type { TargetSettings } from '../../../shared/types/target'

// 40 dB wide: -30 dBFS is 50 points, one point is 0.4 dB.
const SCALE = { bottomDbfs: -50, topDbfs: -10 }
// The band is 40 to 60 points: -34 to -26 dBFS.
const SETTINGS: TargetSettings = {
  centre: 50,
  width: 20,
  practiceSeconds: 5,
  recordingSeconds: 10,
  passPercent: 60
}
const INSIDE = -30
const OUTSIDE = -45

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const target = (): TargetState => store().target

function startRecording(): void {
  store().targetStarted(SCALE)
  store().targetCountdown(3)
  store().targetRecording()
}

beforeEach(() => {
  useAppStore.setState({ target: initialTargetState })
  store().setTargetSettings(SETTINGS)
})

describe('an attempt', () => {
  it('starts with a practice, and keeps the settings and the scale it started with', () => {
    store().targetStarted(SCALE)
    expect(target()).toMatchObject({
      phase: 'practice',
      run: { settings: SETTINGS, scale: SCALE },
      inside: 0,
      total: 0,
      result: null,
      notice: null
    })
  })

  it('cannot be started twice: the second start changes nothing', () => {
    startRecording()
    store().setFastLevel(INSIDE)
    store().targetStarted({ bottomDbfs: -80, topDbfs: 0 })
    expect(target()).toMatchObject({ phase: 'recording', total: 1, run: { scale: SCALE } })
  })

  it('counts down, then records', () => {
    store().targetStarted(SCALE)
    store().targetCountdown(3)
    expect(target()).toMatchObject({ phase: 'countdown', countdownLeft: 3 })
    store().targetCountdown(2)
    expect(target().countdownLeft).toBe(2)
    store().targetRecording()
    expect(target()).toMatchObject({ phase: 'recording', countdownLeft: 0 })
  })

  it('does not count down or record when none is in progress', () => {
    store().targetCountdown(3)
    expect(target().phase).toBe('idle')
    store().targetRecording()
    expect(target().phase).toBe('idle')
    store().targetFinished()
    expect(target().phase).toBe('idle')
  })

  it('is running from the start until the result', () => {
    expect(isTargetRunning(target())).toBe(false)
    store().targetStarted(SCALE)
    expect(isTargetRunning(target())).toBe(true)
    store().targetCountdown(1)
    expect(isTargetRunning(target())).toBe(true)
    store().targetRecording()
    expect(isTargetRunning(target())).toBe(true)
    store().setFastLevel(INSIDE)
    store().targetFinished()
    expect(isTargetRunning(target())).toBe(false)
  })
})

describe('the levels', () => {
  it('are kept as the current level in every phase', () => {
    store().setFastLevel(-41.5)
    expect(target().fastDbfs).toBe(-41.5)
    store().setFastLevel(null)
    expect(target().fastDbfs).toBeNull()
  })

  it('are counted during the recording only', () => {
    store().setFastLevel(INSIDE)
    store().targetStarted(SCALE)
    store().setFastLevel(INSIDE)
    store().targetCountdown(3)
    store().setFastLevel(INSIDE)
    expect(target()).toMatchObject({ inside: 0, total: 0 })

    store().targetRecording()
    store().setFastLevel(INSIDE)
    store().setFastLevel(OUTSIDE)
    store().setFastLevel(INSIDE)
    expect(target()).toMatchObject({ inside: 2, total: 3 })
  })

  it('count as inside on the edges of the band, and outside just beyond', () => {
    startRecording()
    store().setFastLevel(-34) // 40 points: the lower edge
    store().setFastLevel(-26) // 60 points: the upper edge
    expect(target()).toMatchObject({ inside: 2, total: 2 })
    store().setFastLevel(-34.2)
    store().setFastLevel(-25.8)
    expect(target()).toMatchObject({ inside: 2, total: 4 })
  })

  it('a moment without a level is not counted at all', () => {
    startRecording()
    store().setFastLevel(INSIDE)
    store().setFastLevel(null)
    expect(target()).toMatchObject({ inside: 1, total: 1, fastDbfs: null })
  })

  it('are judged against the band the attempt started with, whatever is changed meanwhile', () => {
    startRecording()
    // The fields now describe a band far from -30 dBFS; the attempt still aims at the old one.
    store().setTargetSettings({ ...SETTINGS, centre: 90 })
    store().setFastLevel(INSIDE)
    expect(target()).toMatchObject({ inside: 1, total: 1 })
  })

  it('start again from zero when a recording starts', () => {
    startRecording()
    store().setFastLevel(INSIDE)
    store().setFastLevel(INSIDE)
    store().targetFinished()
    startRecording()
    expect(target()).toMatchObject({ inside: 0, total: 0 })
  })
})

describe('the result', () => {
  function record(inside: number, outside: number): void {
    startRecording()
    for (let i = 0; i < inside; i++) store().setFastLevel(INSIDE)
    for (let i = 0; i < outside; i++) store().setFastLevel(OUTSIDE)
    store().targetFinished()
  }

  it('passes when the share of time in the band reaches the rule', () => {
    record(6, 4)
    expect(target()).toMatchObject({
      phase: 'result',
      result: { percent: 60, passPercent: 60, passed: true }
    })
  })

  it('misses just below the rule', () => {
    record(59, 41)
    expect(target().result).toEqual({ percent: 59, passPercent: 60, passed: false })
  })

  it('uses the rule the attempt started with', () => {
    startRecording()
    store().setTargetSettings({ ...SETTINGS, passPercent: 90 })
    for (let i = 0; i < 7; i++) store().setFastLevel(INSIDE)
    for (let i = 0; i < 3; i++) store().setFastLevel(OUTSIDE)
    store().targetFinished()
    expect(target().result).toEqual({ percent: 70, passPercent: 60, passed: true })
  })

  it('does not exist when nothing was measured: back to idle, with a notice', () => {
    startRecording()
    store().targetFinished()
    expect(target()).toMatchObject({
      phase: 'idle',
      run: null,
      result: null,
      notice: 'nothing-measured'
    })
  })

  it('is cleared by a stop, and so is an attempt in progress', () => {
    record(6, 4)
    store().targetStopped()
    expect(target()).toMatchObject({ phase: 'idle', run: null, result: null, notice: null })

    store().targetStarted(SCALE)
    store().targetStopped('meter-lost')
    expect(target()).toMatchObject({ phase: 'idle', run: null, notice: 'meter-lost' })
    store().dismissTargetNotice()
    expect(target().notice).toBeNull()
  })

  it('is replaced when a new attempt starts', () => {
    record(6, 4)
    store().targetStarted(SCALE)
    expect(target()).toMatchObject({ phase: 'practice', result: null })
  })
})
