import type { ScaleRange } from '../../../shared/types/soundcheck'
import {
  DEFAULT_TARGET_SETTINGS,
  type TargetResult,
  type TargetSettings
} from '../../../shared/types/target'
import { isInsideBand, levelPoints, targetBand, targetOutcome } from '../../../shared/target/target'

// "Cible" slice of the single app store (AD-3). Composed into appStore.ts, not a second store.
//
// An attempt goes idle -> practice -> countdown -> recording -> result. The store only holds
// where it is and what was counted; the clock that moves it from one phase to the next lives
// in targetController.

export type TargetPhase = 'idle' | 'practice' | 'countdown' | 'recording' | 'result'

// What an attempt is judged against, fixed when it starts: changing a setting (or the meter's
// scale) in the middle of an attempt must not move the target the public is aiming at.
export interface TargetRun {
  settings: TargetSettings
  scale: ScaleRange
}

export type TargetNotice = 'meter-lost' | 'nothing-measured'

export interface TargetState {
  settings: TargetSettings
  // Level of the last 300 ms in dBFS, refreshed ten times per second; null when there is none.
  fastDbfs: number | null
  phase: TargetPhase
  // Set from the start of an attempt until it is cleared or cancelled.
  run: TargetRun | null
  // Seconds still to show while the phase is 'countdown'.
  countdownLeft: number
  // Levels received during the recording: how many, and how many inside the band.
  inside: number
  total: number
  result: TargetResult | null
  notice: TargetNotice | null
}

export interface TargetSlice {
  target: TargetState
  setTargetSettings: (settings: TargetSettings) => void
  setFastLevel: (dbfs: number | null) => void
  targetStarted: (scale: ScaleRange) => void
  targetCountdown: (secondsLeft: number) => void
  targetRecording: () => void
  targetFinished: () => void
  // Back to idle, whatever the phase: a cancelled attempt, a cleared result, a lost meter.
  targetStopped: (notice?: TargetNotice) => void
  dismissTargetNotice: () => void
}

export const initialTargetState: TargetState = {
  settings: DEFAULT_TARGET_SETTINGS,
  fastDbfs: null,
  phase: 'idle',
  run: null,
  countdownLeft: 0,
  inside: 0,
  total: 0,
  result: null,
  notice: null
}

/** From Start until the result: the public is playing, and the mic must stay out of the PA. */
export function isTargetRunning(target: TargetState): boolean {
  return target.phase === 'practice' || target.phase === 'countdown' || target.phase === 'recording'
}

type SetState = (
  partial: Partial<TargetSlice> | ((state: TargetSlice) => Partial<TargetSlice> | TargetSlice)
) => void

export function createTargetSlice(set: SetState): TargetSlice {
  const patch = (update: (target: TargetState) => Partial<TargetState>): void =>
    set((state) => ({ target: { ...state.target, ...update(state.target) } }))

  return {
    target: initialTargetState,

    setTargetSettings: (settings) => patch(() => ({ settings })),

    setFastLevel: (dbfs) =>
      patch((target) => {
        if (target.phase !== 'recording' || dbfs === null || !target.run) {
          return { fastDbfs: dbfs }
        }
        // Each level stands for the same slice of time (they arrive at a steady rate), so the
        // share of levels inside the band is the share of the time spent inside it.
        const inside = isInsideBand(
          levelPoints(dbfs, target.run.scale),
          targetBand(target.run.settings)
        )
        return {
          fastDbfs: dbfs,
          inside: target.inside + (inside ? 1 : 0),
          total: target.total + 1
        }
      }),

    targetStarted: (scale) =>
      patch((target) =>
        isTargetRunning(target)
          ? {}
          : {
              phase: 'practice',
              run: { settings: target.settings, scale },
              countdownLeft: 0,
              inside: 0,
              total: 0,
              result: null,
              notice: null
            }
      ),

    targetCountdown: (secondsLeft) =>
      patch((target) =>
        target.phase === 'practice' || target.phase === 'countdown'
          ? { phase: 'countdown', countdownLeft: secondsLeft }
          : {}
      ),

    targetRecording: () =>
      patch((target) =>
        target.phase === 'practice' || target.phase === 'countdown'
          ? { phase: 'recording', countdownLeft: 0, inside: 0, total: 0 }
          : {}
      ),

    targetFinished: () =>
      patch((target) => {
        if (target.phase !== 'recording' || !target.run) return {}
        const result = targetOutcome(target.inside, target.total, target.run.settings.passPercent)
        return result
          ? { phase: 'result', result }
          : { phase: 'idle', run: null, result: null, notice: 'nothing-measured' }
      }),

    targetStopped: (notice) =>
      patch(() => ({
        phase: 'idle',
        run: null,
        countdownLeft: 0,
        result: null,
        notice: notice ?? null
      })),

    dismissTargetNotice: () => patch(() => ({ notice: null }))
  }
}
