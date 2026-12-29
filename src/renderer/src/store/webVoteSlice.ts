import { SIGNED_OUT_SNAPSHOT, type WebVoteSnapshot } from '../../../shared/types/webVote'

// "Web vote" slice of the single app store (AD-3): the picture of things the main process
// sends, kept as it comes. The page computes nothing about the session or the room by
// itself; asking, signing in and following live in webVoteController and in the main process.

export interface WebVoteState {
  snapshot: WebVoteSnapshot
}

export interface WebVoteSlice {
  webVote: WebVoteState
  setWebVoteSnapshot: (snapshot: WebVoteSnapshot) => void
}

export const initialWebVoteState: WebVoteState = { snapshot: SIGNED_OUT_SNAPSHOT }

type SetState = (partial: Partial<WebVoteSlice>) => void

export function createWebVoteSlice(set: SetState): WebVoteSlice {
  return {
    webVote: initialWebVoteState,
    setWebVoteSnapshot: (snapshot) => set({ webVote: { snapshot } })
  }
}
