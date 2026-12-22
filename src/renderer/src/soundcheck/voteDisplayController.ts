import { useAppStore } from '../store/appStore'
import type { SoundcheckState } from '../store/soundcheckSlice'
import type { Vote, VoteDisplayState } from '../../../shared/types/soundcheck'
import { dbfsToScore, isComplete, rankTakes } from '../../../shared/soundcheck/results'

// How long a take's score stays on the audience screen: then back to Ready, or on to the
// winner reveal when that take completed the vote.
export const SCORE_REVEAL_DELAY_MS = 3000

let unsubscribe: (() => void) | null = null
let revealTimer: ReturnType<typeof setTimeout> | null = null
let currentState: VoteDisplayState = { phase: 'ready' }

function sameState(a: VoteDisplayState, b: VoteDisplayState): boolean {
  if (a.phase !== b.phase) return false
  if (a.phase === 'ready' || b.phase === 'ready') return true
  if (a.phase === 'recording' || b.phase === 'recording') {
    return a.phase === 'recording' && b.phase === 'recording' && a.takeNumber === b.takeNumber
  }
  return a.takeNumber === b.takeNumber && a.score === b.score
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

function winnerState(vote: Vote): VoteDisplayState {
  const best = rankTakes(vote)[0]
  return { phase: 'winner', takeNumber: best.label, score: scoreOf(best.take.maxDbfs, vote) }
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
    push({ phase: 'ready' })
    return
  }
  if (current.vote.id !== previous.vote?.id) {
    clearRevealTimer()
    push({ phase: 'ready' })
    return
  }
  if (current.takeRecording) {
    clearRevealTimer()
    push({ phase: 'recording', takeNumber: (current.selectedTake ?? 0) + 1 })
    return
  }
  if (previous.takeRecording && !current.takeRecording) {
    const index = changedTakeIndex(previous.vote, current.vote)
    if (index === null) {
      // Too short, failed or device lost: nothing was recorded. A re-record attempt on an
      // already complete vote can fall back to its winner directly.
      clearRevealTimer()
      push(isComplete(current.vote) ? winnerState(current.vote) : { phase: 'ready' })
      return
    }
    const take = current.vote.takes[index]!
    clearRevealTimer()
    push({
      phase: 'score',
      takeNumber: index + 1,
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
        push({ phase: 'ready' })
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
  currentState = { phase: 'ready' }
}

/** Ensure the audience window exists and has the current state before it loads. */
export async function openVoteDisplay(): Promise<void> {
  await window.api.updateVoteDisplay(currentState)
  await window.api.openVoteDisplay()
}
