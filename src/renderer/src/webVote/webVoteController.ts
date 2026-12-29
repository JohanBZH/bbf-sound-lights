import { useAppStore } from '../store/appStore'
import { reportError } from '../lib/reportError'
import {
  audienceScreenOwner,
  openAudienceScreen,
  showOnAudienceScreen
} from '../soundcheck/audienceScreen'
import { ambientDisplayState } from '../../../shared/ambient/ambient'
import { hostOfServer } from '../../../shared/webVote/webVoteSettings'
import { questionScreen, refusalText, resultScreen } from '../../../shared/webVote/webVote'
import type {
  AdminState,
  PastShow,
  Programme,
  ProgrammeInput,
  ProgrammeSummary,
  QuestionInput,
  WebVoteMethod,
  WebVoteSignIn,
  WebVoteSignInResult,
  WebVoteSnapshot
} from '../../../shared/types/webVote'

// The page's side of the web vote. Everything that touches the network goes through the main
// process (window.api): it holds the session and makes the requests. Here are the actions of
// the panel, each one a request by its path, and what the audience screen shows of the vote.

const NO_ANSWER = 'The server does not answer.'

export type Sent<T = unknown> = { ok: true; data: T } | { ok: false; message: string }

/**
 * One admin request. Never throws: a refusal and a silence both come back as a sentence the
 * caller shows where it makes sense (next to a field, or as a notice with `act`).
 */
export async function send<T = unknown>(
  method: WebVoteMethod,
  path: string,
  body?: unknown
): Promise<Sent<T>> {
  try {
    const answer = await window.api.webVoteRequest(method, path, body)
    if (answer === null) return { ok: false, message: NO_ANSWER }
    if (!answer.ok) return { ok: false, message: refusalText(answer) }
    return { ok: true, data: answer.data as T }
  } catch (error) {
    console.error(`web vote ${method} ${path}:`, error)
    return { ok: false, message: NO_ANSWER }
  }
}

/** A request whose failure is told to the operator as a notice. True when it was accepted. */
export async function act(
  context: string,
  method: WebVoteMethod,
  path: string,
  body?: unknown
): Promise<boolean> {
  const sent = await send(method, path, body)
  if (!sent.ok) {
    useAppStore.getState().pushNotice({
      kind: 'error',
      key: `web-vote:${context}`,
      message: `${context}: ${sent.message}`
    })
  }
  return sent.ok
}

// --- The session ----------------------------------------------------------------------------

let unsubscribe: (() => void) | null = null

/** Starts listening to the main process and asks for the picture of things as it is now. */
export async function initWebVote(): Promise<void> {
  if (unsubscribe) return
  let told = false
  unsubscribe = window.api.onWebVoteSnapshot((snapshot) => {
    told = true
    applySnapshot(snapshot)
  })
  try {
    const snapshot = await window.api.getWebVoteSnapshot()
    // A snapshot pushed while the question was on its way is newer than its answer.
    if (!told) applySnapshot(snapshot)
  } catch (error) {
    reportError('Could not start the web vote', error)
  }
}

/** Test hook. */
export function resetWebVoteController(): void {
  unsubscribe?.()
  unsubscribe = null
  shown = null
}

export async function signInWebVote(input: WebVoteSignIn): Promise<WebVoteSignInResult> {
  try {
    return await window.api.webVoteSignIn(input)
  } catch (error) {
    console.error('web vote sign-in:', error)
    return { ok: false, reason: 'unreachable', message: 'The sign-in could not be sent.' }
  }
}

export function signOutWebVote(): void {
  void window.api
    .webVoteSignOut()
    .catch((error: unknown) => reportError('Could not sign out of the web vote', error))
}

export function refreshWebVote(): void {
  void window.api.refreshWebVote().catch(() => {
    // The panel already says the server does not answer.
  })
}

// --- The room and its questions ---------------------------------------------------------------

export const openEmptyRoom = (name: string, limit: number): Promise<boolean> =>
  act('Could not open the room', 'POST', '/api/admin/room', { name, limit })

export const openRoomWith = (programmeId: number): Promise<boolean> =>
  act('Could not open the room', 'POST', '/api/admin/room', { programme: programmeId })

export const closeRoom = (): Promise<boolean> =>
  act('Could not close the room', 'DELETE', '/api/admin/room')

export const setRoomLimit = (limit: number): Promise<boolean> =>
  act('Could not change the limit', 'PATCH', '/api/admin/room', { limit })

export const pushQuestion = (id: number): Promise<boolean> =>
  act('Could not push the question', 'POST', `/api/admin/questions/${id}/push`)

export const closeQuestion = (id: number): Promise<boolean> =>
  act('Could not close the vote', 'POST', `/api/admin/questions/${id}/close`)

export const cancelQuestion = (id: number): Promise<boolean> =>
  act('Could not cancel the question', 'POST', `/api/admin/questions/${id}/cancel`)

export const askAgain = (id: number): Promise<boolean> =>
  act('Could not copy the question', 'POST', `/api/admin/questions/${id}/again`)

export const deleteQuestion = (id: number): Promise<boolean> =>
  act('Could not delete the question', 'DELETE', `/api/admin/questions/${id}`)

export const reorderWaiting = (ids: number[]): Promise<boolean> =>
  act('Could not change the order', 'PUT', '/api/admin/waiting', { ids })

export const rejectProposal = (id: number): Promise<boolean> =>
  act('Could not reject the proposal', 'POST', `/api/admin/proposals/${id}/reject`)

export const acceptProposalAsIs = (id: number): Promise<boolean> =>
  act('Could not accept the proposal', 'POST', `/api/admin/proposals/${id}/accept`)

// These three come from a form: their refusal is shown in the form, not as a notice.
export const addQuestion = (input: QuestionInput): Promise<Sent> =>
  send('POST', '/api/admin/questions', input)

export const editQuestion = (id: number, input: QuestionInput): Promise<Sent> =>
  send('PUT', `/api/admin/questions/${id}`, input)

/** Accepts a proposal of the MC, as it is or as the admin rewrote it. */
export const acceptProposal = (id: number, input?: QuestionInput): Promise<Sent> =>
  send('POST', `/api/admin/proposals/${id}/accept`, input)

// --- Programmes and history -------------------------------------------------------------------

export async function loadProgrammes(): Promise<Sent<ProgrammeSummary[]>> {
  const sent = await send<{ programmes: ProgrammeSummary[] }>('GET', '/api/admin/programmes')
  return sent.ok ? { ok: true, data: sent.data.programmes } : sent
}

export const loadProgramme = (id: number): Promise<Sent<Programme>> =>
  send<Programme>('GET', `/api/admin/programmes/${id}`)

/** Creates the programme, or replaces it as a whole when it has an id. */
export const saveProgramme = (
  id: number | null,
  input: ProgrammeInput
): Promise<Sent<Programme>> =>
  id === null
    ? send<Programme>('POST', '/api/admin/programmes', input)
    : send<Programme>('PUT', `/api/admin/programmes/${id}`, input)

export const deleteProgramme = (id: number): Promise<boolean> =>
  act('Could not delete the programme', 'DELETE', `/api/admin/programmes/${id}`)

export async function loadHistory(): Promise<Sent<PastShow[]>> {
  const sent = await send<{ shows: PastShow[] }>('GET', '/api/admin/history')
  return sent.ok ? { ok: true, data: sent.data.shows } : sent
}

// --- The audience screen ----------------------------------------------------------------------

// What the web vote last put on the audience screen. The screen is shared (see
// audienceScreen); this is only looked at while the web vote has it.
let shown: { kind: 'join'; roomId: number } | { kind: 'question'; questionId: number } | null = null

const stateNow = (): AdminState | null => useAppStore.getState().webVote.snapshot.state

const failed = (error: unknown): void =>
  reportError('Could not show it on the audience screen', error)

/** How to join the room: the QR code, the address and the code. Opens the screen if needed. */
export async function showJoinOnScreen(): Promise<void> {
  const { state, settings } = useAppStore.getState().webVote.snapshot
  const room = state?.room
  if (!room) return
  try {
    // Without the picture the screen still says where to go and which code to type.
    const qr = await window.api.getWebVoteRoomQr().catch(() => null)
    shown = { kind: 'join', roomId: room.id }
    await openAudienceScreen('web', {
      phase: 'web-join',
      qr,
      host: hostOfServer(settings.server),
      code: room.code
    })
  } catch (error) {
    failed(error)
  }
}

/** The question on the phones, and its choices. */
export async function showQuestionOnScreen(): Promise<void> {
  const question = stateNow()?.question
  if (!question) return
  try {
    shown = { kind: 'question', questionId: question.id }
    await openAudienceScreen('web', questionScreen(question))
  } catch (error) {
    failed(error)
  }
}

/**
 * The result of the last closed question. Only ever on the operator's request: the vote is
 * secret until the admin decides to show what was chosen.
 */
export async function showResultOnScreen(): Promise<void> {
  const result = stateNow()?.lastResult
  const screen = result ? resultScreen(result) : null
  if (!screen) return
  try {
    shown = null
    await openAudienceScreen('web', screen)
  } catch (error) {
    failed(error)
  }
}

/** Opens the audience screen on what the web vote has to show now (the header's button). */
export async function openWebVoteDisplay(): Promise<void> {
  if (stateNow()?.question) await showQuestionOnScreen()
  else await showJoinOnScreen()
}

/**
 * Takes off the audience screen what has stopped being true: a question that is no longer on
 * the phones, the way into a room that is closed. The ambiance takes its place. A result
 * stays until the operator shows something else.
 */
function followOnScreen(state: AdminState | null): void {
  if (shown === null || audienceScreenOwner() !== 'web') return
  const stale =
    shown.kind === 'question'
      ? state?.question?.id !== shown.questionId
      : state?.room?.id !== shown.roomId
  if (!stale) return
  shown = null
  showOnAudienceScreen('ambient', ambientDisplayState(useAppStore.getState().ambient.settings))
}

function applySnapshot(snapshot: WebVoteSnapshot): void {
  useAppStore.getState().setWebVoteSnapshot(snapshot)
  // While the server is unreachable the state is the last one seen, and may still be true.
  if (snapshot.link !== 'unreachable') followOnScreen(snapshot.state)
}
