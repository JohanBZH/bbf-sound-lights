import { useAppStore, type AppState } from '../store/appStore'
import { isTargetRunning, type TargetState } from '../store/targetSlice'
import { reportError } from '../lib/reportError'
import { DEFAULT_SOUNDCHECK_SETTINGS, type ScaleRange } from '../../../shared/types/soundcheck'
import {
  TARGET_COUNTDOWN_SECONDS,
  type TargetDisplayState,
  type TargetSettings
} from '../../../shared/types/target'
import { gaugeOf, normalizeTargetSettings } from '../../../shared/target/target'
import {
  audienceScreenOwner,
  openAudienceScreen,
  sameScreen,
  showOnAudienceScreen
} from './audienceScreen'

// Runs "Cible": feeds the fast level into the store, moves an attempt from one phase to the
// next on a clock, and keeps the audience screen in step with it.

let unsubscribe: (() => void) | null = null
let timer: ReturnType<typeof setTimeout> | null = null
// Bumped whenever an attempt starts or is stopped: a timer set for an attempt that is no
// longer the current one finds another number and does nothing.
let runToken = 0
// The target's screen as last computed, shown or not.
let lastScreen: TargetDisplayState | null = null

function scaleOf(state: AppState): ScaleRange {
  return state.soundcheck.settings?.scale ?? DEFAULT_SOUNDCHECK_SETTINGS.scale
}

/** What the audience screen shows for a state of the target. */
export function targetDisplayState(target: TargetState, scale: ScaleRange): TargetDisplayState {
  if (target.phase === 'result' && target.result) {
    return {
      phase: 'target-result',
      passed: target.result.passed,
      percent: target.result.percent
    }
  }
  if (!isTargetRunning(target) || !target.run) {
    // Waiting: the band is shown, and no level. A needle that follows the room before the
    // game is announced would only distract.
    return { phase: 'target-ready', gauge: gaugeOf(null, target.settings, scale) }
  }
  const gauge = gaugeOf(target.fastDbfs, target.run.settings, target.run.scale)
  switch (target.phase) {
    case 'practice':
      return {
        phase: 'target-practice',
        gauge,
        durationMs: target.run.settings.practiceSeconds * 1000
      }
    case 'countdown':
      return { phase: 'target-countdown', gauge, secondsLeft: target.countdownLeft }
    default:
      return {
        phase: 'target-recording',
        gauge,
        durationMs: target.run.settings.recordingSeconds * 1000
      }
  }
}

function clearTimer(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

function handleChange(state: AppState, prev: AppState): void {
  if (state.soundcheck.status?.state !== 'running') {
    // No meter, no game: an attempt in progress is cancelled (its share of time would be
    // computed on a gap), and the last level is not left frozen on the gauges.
    if (isTargetRunning(state.target)) {
      runToken++
      clearTimer()
      state.targetStopped('meter-lost')
      return
    }
    if (state.target.fastDbfs !== null) {
      state.setFastLevel(null)
      return
    }
  }

  if (state.target === prev.target && scaleOf(state) === scaleOf(prev)) return
  const screen = targetDisplayState(state.target, scaleOf(state))
  if (lastScreen && sameScreen(screen, lastScreen)) return
  lastScreen = screen
  // An attempt, and its result, take the audience screen. While nothing is being played, a
  // change (a setting being adjusted) is only shown if the target already has the screen.
  if (state.target.phase !== 'idle' || audienceScreenOwner() === 'target') {
    showOnAudienceScreen('target', screen)
  }
}

export async function initTarget(): Promise<void> {
  if (unsubscribe) return
  const offLevel = window.api.onSoundcheckFastLevel((dbfs) => {
    const { target, setFastLevel } = useAppStore.getState()
    // "Still no level" ten times per second is not news.
    if (dbfs === null && target.fastDbfs === null) return
    setFastLevel(dbfs)
  })
  const offStore = useAppStore.subscribe(handleChange)
  unsubscribe = () => {
    offLevel()
    offStore()
  }
  try {
    useAppStore.getState().setTargetSettings(await window.api.getTargetSettings())
  } catch (error) {
    reportError('Could not load the target settings', error)
  }
}

/** Test hook: forget the subscriptions, the clock and the screen. */
export function resetTargetController(): void {
  unsubscribe?.()
  unsubscribe = null
  runToken++
  clearTimer()
  lastScreen = null
}

/**
 * Starts an attempt: practice, countdown, recording, result. Each phase arms the timer that
 * ends it, so there is a single timer at any time and stopping an attempt means clearing it.
 */
export function startTargetRun(): void {
  const state = useAppStore.getState()
  if (isTargetRunning(state.target) || state.soundcheck.status?.state !== 'running') return
  const token = ++runToken
  clearTimer()
  state.targetStarted(scaleOf(state))
  const { practiceSeconds, recordingSeconds } = state.target.settings

  const after = (seconds: number, next: () => void): void => {
    timer = setTimeout(() => {
      timer = null
      if (token === runToken) next()
    }, seconds * 1000)
  }
  const record = (): void => {
    useAppStore.getState().targetRecording()
    after(recordingSeconds, () => useAppStore.getState().targetFinished())
  }
  const countdown = (secondsLeft: number): void => {
    useAppStore.getState().targetCountdown(secondsLeft)
    after(1, () => (secondsLeft > 1 ? countdown(secondsLeft - 1) : record()))
  }

  if (practiceSeconds > 0) {
    after(practiceSeconds, () => countdown(TARGET_COUNTDOWN_SECONDS))
  } else {
    countdown(TARGET_COUNTDOWN_SECONDS)
  }
}

/** Cancels the attempt in progress, or clears the result on screen. */
export function stopTargetRun(): void {
  runToken++
  clearTimer()
  useAppStore.getState().targetStopped()
}

/**
 * Applies new settings at once and saves them. What is kept is what the main process says it
 * saved (the same values, brought back inside their limits).
 */
export async function saveTargetSettings(settings: TargetSettings): Promise<void> {
  useAppStore.getState().setTargetSettings(normalizeTargetSettings(settings))
  try {
    const saved = await window.api.setTargetSettings(settings)
    useAppStore.getState().setTargetSettings(saved)
  } catch (error) {
    reportError('The target settings are not saved (they apply until the app closes)', error)
  }
}

/** Opens the audience window on the target's screen, as it is now. */
export async function openTargetDisplay(): Promise<void> {
  const state = useAppStore.getState()
  lastScreen = targetDisplayState(state.target, scaleOf(state))
  await openAudienceScreen('target', lastScreen)
}
