import { useAppStore } from '../store/appStore'
import type { SoundcheckState } from '../store/soundcheckSlice'
import type { Vote, VoteDisplayState } from '../../../shared/types/soundcheck'
import { dbfsToScore, isComplete, rankTakes, voteLabels } from '../../../shared/soundcheck/results'

// How long a take's score stays on the audience screen: then back to Ready, or on to the
// winner reveal when that take completed the vote.
export const SCORE_REVEAL_DELAY_MS = 3000

let unsubscribe: (() => void) | null = null
let revealTimer: ReturnType<typeof setTimeout> | null = null
let currentState: VoteDisplayState = { phase: 'ready', labels: [] }

function sameLabels(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((label, index) => label === b[index])
}

function sameState(a: VoteDisplayState, b: VoteDisplayState): boolean {
  if (a.phase !== b.phase) return false
  if (a.phase === 'ready' && b.phase === 'ready') return sameLabels(a.labels, b.labels)
  if (a.phase === 'recording' && b.phase === 'recording') {
    return a.takeNumber === b.takeNumber && a.label === b.label
  }
  if (
    (a.phase === 'score' && b.phase === 'score') ||
    (a.phase === 'winner' && b.phase === 'winner')
  ) {
    return a.takeNumber === b.takeNumber && a.label === b.label && a.score === b.score
  }
  return false
}

function push(state: VoteDisplayState): void {
  if (sameState(currentState, state)) return
  currentState = state
  void window.api.updateVoteDisplay(state).catch(() => {
    // The display window may have been closed; the next state change will try again.
  })
}

function clearRevealTimer(): void {
  if (revealTimer !== null) {
    clearTimeout(revealTimer)
    revealTimer = null
  }
}

function scoreOf(maxDbfs: number, vote: Vote): number {
  return Math.round(dbfsToScore(maxDbfs, vote.scale))
}

function labelFor(labels: string[], takeNumber: number): string {
  return labels[takeNumber - 1] ?? String(takeNumber)
}

function winnerState(vote: Vote): VoteDisplayState {
  const best = rankTakes(vote)[0]
  return {
    phase: 'winner',
    takeNumber: best.label,
    label: labelFor(voteLabels(vote), best.label),
    score: scoreOf(best.take.maxDbfs, vote)
  }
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
    } else {
      push({
        ...currentState,
        label: labelFor(labels, currentState.takeNumber)
      })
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
      // already complete vote can fall back to its winner directly.
      clearRevealTimer()
      push(isComplete(current.vote) ? winnerState(current.vote) : { phase: 'ready', labels })
      return
    }
    const take = current.vote.takes[index]!
    clearRevealTimer()
    push({
      phase: 'score',
      takeNumber: index + 1,
      label: labelFor(labels, index + 1),
      score: scoreOf(take.maxDbfs, current.vote)
    })
    const voteId = current.vote.id
    revealTimer = setTimeout(() => {
      revealTimer = null
      const latest = useAppStore.getState().soundcheck
      if (latest.vote?.id !== voteId || latest.takeRecording) return
      if (isComplete(latest.vote)) {
        push(winnerState(latest.vote))
      } else {
        push({ phase: 'ready', labels: voteLabels(latest.vote) })
      }
    }, SCORE_REVEAL_DELAY_MS)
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
}

/** Ensure the audience window exists and has the current state before it loads. */
export async function openVoteDisplay(): Promise<void> {
  await window.api.updateVoteDisplay(currentState)
  await window.api.openVoteDisplay()
}
