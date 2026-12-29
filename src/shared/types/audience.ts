import type { VoteDisplayState } from './soundcheck'
import type { TargetDisplayState } from './target'
import type { AmbientDisplayState } from './ambient'
import type { WebVoteDisplayState } from './webVote'

// Everything the audience window can be asked to show. Each kind of screen has its own
// phases, and the phase's name says which kind it is.
export type AudienceDisplayState =
  VoteDisplayState | TargetDisplayState | AmbientDisplayState | WebVoteDisplayState

export function isTargetDisplayState(state: AudienceDisplayState): state is TargetDisplayState {
  return state.phase.startsWith('target-')
}

export function isAmbientDisplayState(state: AudienceDisplayState): state is AmbientDisplayState {
  return state.phase === 'ambient'
}

export function isWebVoteDisplayState(state: AudienceDisplayState): state is WebVoteDisplayState {
  return state.phase.startsWith('web-')
}
