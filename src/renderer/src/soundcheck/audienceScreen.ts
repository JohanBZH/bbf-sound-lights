import type { AudienceDisplayState } from '../../../shared/types/audience'

// There is one audience window and four things that want to show something on it: the vote,
// the target, the ambiance and the web vote. Each one sends a screen when it has something
// new to show, and the last one to do so has the screen. This module remembers who that is,
// so that the others do not take the screen back for a change the public is not meant to see
// (the operator adjusting a target band, or picking the next background, while a vote is
// displayed).

export type ScreenOwner = 'vote' | 'target' | 'ambient' | 'web'

const INITIAL: AudienceDisplayState = { phase: 'ready', labels: [] }

let owner: ScreenOwner = 'vote'
let shown: AudienceDisplayState = INITIAL

// A screen is a small tree of strings and numbers, always built with its keys in the same
// order: comparing the JSON text compares the content.
export function sameScreen(a: AudienceDisplayState, b: AudienceDisplayState): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function audienceScreenOwner(): ScreenOwner {
  return owner
}

/** Shows `state` and gives `who` the screen. Does nothing if it is exactly what `who` shows. */
export function showOnAudienceScreen(who: ScreenOwner, state: AudienceDisplayState): void {
  if (owner === who && sameScreen(shown, state)) return
  owner = who
  shown = state
  void window.api.updateVoteDisplay(state).catch(() => {
    // The display window may have been closed; the next change will try again.
  })
}

/** Opens the audience window (or brings it back) showing `state`, and gives `who` the screen. */
export async function openAudienceScreen(
  who: ScreenOwner,
  state: AudienceDisplayState
): Promise<void> {
  owner = who
  shown = state
  // The state goes first: main keeps it, and the window reads it when it loads.
  await window.api.updateVoteDisplay(state)
  await window.api.openVoteDisplay()
}

/** Test hook. */
export function resetAudienceScreen(): void {
  owner = 'vote'
  shown = INITIAL
}
