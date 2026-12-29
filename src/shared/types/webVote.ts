import type { components } from '../webVote/api.gen'

// The web vote ("vote secret") lives on a server; this app is one of its clients, like the
// admin page in a browser. The shapes of what the server says are not written here by hand:
// they are generated from the service's interface document (polling-app/api/openapi.yaml,
// `npm run gen:api`), so the two sides cannot drift apart without the compiler saying so.

type Schemas = components['schemas']

export type AdminState = Schemas['AdminState']
export type AdminRoom = Schemas['AdminRoom']
export type LiveQuestion = Schemas['LiveQuestion']
export type QuestionResult = Schemas['Result']
export type WaitingQuestion = Schemas['WaitingQuestion']
export type ProposedQuestion = Schemas['Question']
export type QuestionInput = Schemas['QuestionInput']
export type Programme = Schemas['Programme']
export type ProgrammeInput = Schemas['ProgrammeInput']
export type ProgrammeSummary = Schemas['ProgrammeList']['programmes'][number]
export type PastShow = Schemas['History']['shows'][number]
export type WebVoteErrorCode = Schemas['Error']['error']

/** What is kept on this machine. Never the password, never the session. */
export interface WebVoteSettings {
  // The service's address, as "https://host". The show's own until another one is typed.
  server: string
  // The account name typed last, to fill the form. A name is not a secret.
  name: string
  // The height the operator gave the panel, in pixels.
  height: number
}

export const WEB_VOTE_HEIGHT_LIMITS = { min: 220, max: 4000 } as const

// The show's own service. It only fills the form the first time: the address typed at a
// sign-in replaces it.
export const DEFAULT_WEB_VOTE_SERVER = 'https://missgameever.fun'

export const DEFAULT_WEB_VOTE_SETTINGS: WebVoteSettings = {
  server: DEFAULT_WEB_VOTE_SERVER,
  name: '',
  height: 340
}

/**
 * Where this app stands with the service.
 * - signed-out: no session. The form is shown.
 * - connecting: a session is held and the first answer has not come yet.
 * - online: the last question to the service was answered.
 * - unreachable: the last one was not. The state shown is the last one seen; the phones are
 *   not affected, the vote lives on the server.
 */
export type WebVoteLink = 'signed-out' | 'connecting' | 'online' | 'unreachable'

/** Everything the panel needs, sent by the main process each time something changes. */
export interface WebVoteSnapshot {
  settings: WebVoteSettings
  link: WebVoteLink
  // The account signed in, or null.
  account: string | null
  // The last state the service gave, or null before the first one.
  state: AdminState | null
  // When that state was received (milliseconds since 1970), or null.
  seenAt: number | null
  // Why the form is back, when it is: the service ended the session, or the account signed
  // in is not the admin's.
  notice: 'session-ended' | null
}

export const SIGNED_OUT_SNAPSHOT: WebVoteSnapshot = {
  settings: DEFAULT_WEB_VOTE_SETTINGS,
  link: 'signed-out',
  account: null,
  state: null,
  seenAt: null,
  notice: null
}

/**
 * What this machine has to keep a session between two runs. `backend` is the name Electron
 * gives the store it found: `gnome_libsecret` or `kwallet` on Linux, `basic_text` when it
 * found none; `system` elsewhere.
 */
export interface WebVoteKeychain {
  canRemember: boolean
  backend: string
}

export interface WebVoteSignIn {
  server: string
  name: string
  password: string
  remember: boolean
}

export type WebVoteSignInResult =
  | { ok: true }
  | {
      ok: false
      // bad-address: not an address this app accepts. unreachable: no answer. refused: the
      // service said no (wrong name or password, too many attempts). not-admin: the account
      // is the MC's.
      reason: 'bad-address' | 'unreachable' | 'refused' | 'not-admin'
      message: string
    }

/**
 * An answer of the service to one request: its status, and its body when it is JSON. A
 * refusal (409 "a room is already open") is an answer like any other. `null` stands for "no
 * answer": the service could not be reached, or failed.
 */
export interface WebVoteAnswer {
  status: number
  ok: boolean
  data: unknown
}

/**
 * What the web vote puts on the audience screen, besides a result (which uses the same
 * screens as the Applaudimètre's choice).
 */
export type WebVoteDisplayState =
  // How to join: the QR code (a `data:` picture), the address to type and the room's code.
  | { phase: 'web-join'; qr: string | null; host: string; code: string }
  // The question on the phones, and its choices.
  | { phase: 'web-question'; text: string; options: string[] }

export type WebVoteMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
