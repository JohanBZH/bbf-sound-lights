import { useAppStore } from '../store/appStore'
import type { SoundcheckState } from '../store/soundcheckSlice'
import type { Vote, VoteDisplayBar, VoteDisplayState } from '../../../shared/types/soundcheck'
import {
  openAudienceScreen,
  resetAudienceScreen,
  sameScreen,
  showOnAudienceScreen
} from './audienceScreen'
import {
  barLevels,
  isComplete,
  leadingTakes,
  rankTakes,
  voteLabels
} from '../../../shared/soundcheck/results'

// How long the bars stay on the audience screen after an option was heard: then back to the
// announcement, or on to the outcome when that option completed the vote.
export const HEARD_DISPLAY_MS = 3000

let unsubscribe: (() => void) | null = null
let revealTimer: ReturnType<typeof setTimeout> | null = null
let currentState: VoteDisplayState = { phase: 'ready', labels: [] }

function sameLabels(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((label, index) => label === b[index])
}

// The audience window is shared with the target (see audienceScreen). Only a change of the
// vote's own screen is sent, and it takes the audience screen for the vote. The comparison
// with the vote's last screen matters: this runs on every change of the store, the target's
// included, and must not put the vote back on screen because a gauge moved.
function push(state: VoteDisplayState): void {
  if (sameScreen(currentState, state)) return
  currentState = state
  showOnAudienceScreen('vote', state)
}

function clearRevealTimer(): void {
  if (revealTimer !== null) {
    clearTimeout(revealTimer)
    revealTimer = null
  }
}

function labelFor(labels: string[], takeNumber: number): string {
  return labels[takeNumber - 1] ?? String(takeNumber)
}

function barsOf(vote: Vote): VoteDisplayBar[] {
  const levels = barLevels(vote)
  return voteLabels(vote).map((label, index) => ({ label, level: levels[index] }))
}

function heardState(vote: Vote, takeNumber: number): VoteDisplayState {
  return { phase: 'heard', takeNumber, bars: barsOf(vote) }
}

/**
 * What a complete vote says. One option stands out: it is the choice. Several are within the
 * margin where a measurement cannot tell them apart (see TOO_CLOSE_DB): the choice is shared,
 * and it is for the MC to decide or to ask again. The screen never names a choice the
 * measurement does not support.
 */
function outcomeState(vote: Vote): VoteDisplayState {
  const leading = leadingTakes(rankTakes(vote)).map((entry) => entry.label)
  const bars = barsOf(vote)
  if (leading.length >= 2) {
    return { phase: 'shared', takeNumbers: [...leading].sort((a, b) => a - b), bars }
  }
  return { phase: 'choice', takeNumber: leading[0], bars }
}

function changedTakeIndex(previous: Vote | null, current: Vote): number | null {
  if (!previous) return null
  for (let index = 0; index < current.takes.length; index++) {
    if (current.takes[index] !== null && current.takes[index] !== previous.takes[index]) {
      return index
    }
  }
  return null
}

function handleChange(previous: SoundcheckState, current: SoundcheckState): void {
  if (!current.vote) {
    clearRevealTimer()
    push({ phase: 'ready', labels: [] })
    return
  }
  if (current.vote.id !== previous.vote?.id) {
    clearRevealTimer()
    push({ phase: 'ready', labels: voteLabels(current.vote) })
    return
  }
  const labels = voteLabels(current.vote)
  if (previous.vote && !sameLabels(labels, voteLabels(previous.vote))) {
    // Editing a label while the screen is up updates whatever is currently displayed.
    if (currentState.phase === 'ready') {
      push({ phase: 'ready', labels })
    } else if (currentState.phase === 'recording') {
      push({
        phase: 'recording',
        takeNumber: currentState.takeNumber,
        label: labelFor(labels, currentState.takeNumber)
      })
    } else if (currentState.phase === 'heard') {
      push(heardState(current.vote, currentState.takeNumber))
    } else {
      push(outcomeState(current.vote))
    }
    return
  }
  if (current.takeRecording) {
    clearRevealTimer()
    const takeNumber = (current.selectedTake ?? 0) + 1
    push({ phase: 'recording', takeNumber, label: labelFor(labels, takeNumber) })
    return
  }
  if (previous.takeRecording && !current.takeRecording) {
    const index = changedTakeIndex(previous.vote, current.vote)
    if (index === null) {
      // Too short, failed or device lost: nothing was recorded. A re-record attempt on an
      // already complete vote can fall back to its outcome directly.
      clearRevealTimer()
      push(isComplete(current.vote) ? outcomeState(current.vote) : { phase: 'ready', labels })
      return
    }
    clearRevealTimer()
    push(heardState(current.vote, index + 1))
    const voteId = current.vote.id
    revealTimer = setTimeout(() => {
      revealTimer = null
      const latest = useAppStore.getState().soundcheck
      if (latest.vote?.id !== voteId || latest.takeRecording) return
      if (isComplete(latest.vote)) {
        push(outcomeState(latest.vote))
      } else {
        push({ phase: 'ready', labels: voteLabels(latest.vote) })
      }
    }, HEARD_DISPLAY_MS)
  }
}

export function initVoteDisplayController(): void {
  if (unsubscribe) return
  unsubscribe = useAppStore.subscribe((state, prevState) => {
    handleChange(prevState.soundcheck, state.soundcheck)
  })
}

/** Test hook: forget the subscription and pending reveal timer. */
export function resetVoteDisplayController(): void {
  unsubscribe?.()
  unsubscribe = null
  clearRevealTimer()
  currentState = { phase: 'ready', labels: [] }
  resetAudienceScreen()
}

/** Ensure the audience window exists and has the current state before it loads. */
export async function openVoteDisplay(): Promise<void> {
  await openAudienceScreen('vote', currentState)
}
