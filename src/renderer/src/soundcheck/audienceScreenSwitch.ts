import { useAppStore } from '../store/appStore'
import { isTargetRunning } from '../store/targetSlice'
import { isComplete } from '../../../shared/soundcheck/results'
import { audienceScreenOwner, type ScreenOwner } from './audienceScreen'
import { openVoteDisplay } from './voteDisplayController'
import { openTargetDisplay } from './targetController'
import { openAmbientDisplay } from './ambientController'
import { openWebVoteDisplay } from '../webVote/webVoteController'

// The header button of the operator window opens and closes the audience window. It belongs
// to no panel, so it has to decide by itself what the window opens on. The rule: the
// interaction in progress, if there is one; the ambiance otherwise.
//
// "In progress" means the public is being asked something right now:
// - the Applaudimètre has a vote with a take still to record (or a take is being recorded);
// - the Cible is between Start and its result.
// - the web vote has a question on the phones.
// A finished vote and a target's result are not in progress: once the answer has been seen,
// the screen goes back to the ambiance.

/** Which of the four would get the screen if it were opened now. */
export function screenToOpenOn(): ScreenOwner {
  const state = useAppStore.getState()
  const { vote, takeRecording } = state.soundcheck
  const inProgress: ScreenOwner[] = []
  if (isTargetRunning(state.target)) inProgress.push('target')
  if (takeRecording || (vote !== null && !isComplete(vote))) inProgress.push('vote')
  if (state.webVote.snapshot.state?.question) inProgress.push('web')
  if (inProgress.length === 0) return 'ambient'
  // Both at once is unusual. The one that had the screen last keeps it.
  const owner = audienceScreenOwner()
  return inProgress.includes(owner) ? owner : inProgress[0]
}

const OPENERS: Record<ScreenOwner, () => Promise<void>> = {
  vote: openVoteDisplay,
  target: openTargetDisplay,
  ambient: openAmbientDisplay,
  web: openWebVoteDisplay
}

export function openAudienceScreenByDefault(): Promise<void> {
  return OPENERS[screenToOpenOn()]()
}

export function closeAudienceScreen(): Promise<void> {
  return window.api.closeVoteDisplay()
}
