import { promises as fs } from 'fs'
import {
  type AdminState,
  type WebVoteKeychain,
  type WebVoteAnswer,
  type WebVoteLink,
  type WebVoteSettings,
  type WebVoteSignIn,
  type WebVoteSignInResult,
  type WebVoteSnapshot
} from '../../shared/types/webVote'
import {
  isAdminPath,
  isWebVoteMethod,
  normalizeWebVoteSettings,
  parseServerAddress
} from '../../shared/webVote/webVoteSettings'
import { serialized, writeJsonAtomic } from '../jsonFile'
import { openEventStream } from './eventStream'
import type { HeldSession, SessionVault } from './sessionVault'
import { callService, fetchPicture, type FetchLike } from './voteClient'

/** Never fails: a missing or damaged file gives the defaults. */
export async function readWebVoteSettings(filePath: string): Promise<WebVoteSettings> {
  try {
    return normalizeWebVoteSettings(JSON.parse(await fs.readFile(filePath, 'utf-8')))
  } catch {
    return normalizeWebVoteSettings(null)
  }
}

// How often the state is asked for. The event stream says when it changes; the clock is the
// net under it. Same figures as the admin page in a browser (polling-app/web/static/staff.js).
const POLL_MS = 3000 // while the stream is not working
const SAFETY_MS = 15_000 // while it is
const TICK_MS = 1000

interface Options {
  settingsPath: string
  vault: SessionVault
  /** Called with the new picture of things each time something changed. */
  notify: (snapshot: WebVoteSnapshot) => void
  fetchImpl?: FetchLike
  now?: () => number
  pollMs?: number
  safetyMs?: number
  tickMs?: number
}

function isAdminState(data: unknown): data is AdminState {
  const state = data as Partial<AdminState> | null
  return (
    typeof state === 'object' &&
    state !== null &&
    typeof state.version === 'number' &&
    Array.isArray(state.waiting) &&
    Array.isArray(state.proposals)
  )
}

const messageOf = (answer: WebVoteAnswer): string => {
  const { error, message } = (answer.data ?? {}) as { error?: unknown; message?: unknown }
  if (error === 'bad_credentials') return 'Wrong name or password.'
  if (error === 'too_many') return 'Too many attempts. Wait a minute, then try again.'
  if (typeof message === 'string' && message !== '') return message
  return `The service refused (${answer.status}).`
}

/**
 * Main-process side of the web vote: holds the session, talks to the service, and keeps the
 * page told of the state of the room.
 *
 * The page never sees the session. It sends "sign in with this password" once, then asks for
 * admin actions by their path; this class adds the session and sends them to the one address
 * the session belongs to.
 */
export class WebVoteService {
  private readonly fetchImpl: FetchLike
  private readonly now: () => number
  private readonly pollMs: number
  private readonly safetyMs: number
  private readonly tickMs: number

  private settings: WebVoteSettings = normalizeWebVoteSettings(null)
  private started: Promise<void> | null = null
  private session: HeldSession | null = null
  private link: WebVoteLink = 'signed-out'
  private state: AdminState | null = null
  private seenAt: number | null = null
  private notice: WebVoteSnapshot['notice'] = null

  // Following the state: the stream, whether it has spoken, when the state was last asked.
  private closeStream: (() => void) | null = null
  private streamOpened = 0
  private live = false
  private asked = 0
  private clock: ReturnType<typeof setInterval> | null = null
  private refreshing: Promise<void> | null = null
  private refreshAgain = false

  constructor(private readonly options: Options) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.pollMs = options.pollMs ?? POLL_MS
    this.safetyMs = options.safetyMs ?? SAFETY_MS
    this.tickMs = options.tickMs ?? TICK_MS
  }

  /** Reads the settings and the kept session, once. Everything else waits for it. */
  start(): Promise<void> {
    this.started ??= (async () => {
      this.settings = await readWebVoteSettings(this.options.settingsPath)
      const kept = await this.options.vault.load()
      // A session is only used for the service that gave it.
      if (kept && kept.server === this.settings.server && this.settings.server !== '') {
        this.session = kept
        this.link = 'connecting'
        void this.follow()
      }
    })()
    return this.started
  }

  async getSnapshot(): Promise<WebVoteSnapshot> {
    await this.start()
    return this.snapshot()
  }

  /**
   * Whether this machine can keep a session between two runs of the app: it needs a keychain
   * to encrypt it. Asked by the sign-in form, and not sent with every snapshot: answering it
   * is what consults the keychain.
   */
  keychain(): WebVoteKeychain {
    const { vault } = this.options
    return { canRemember: vault.canRemember(), backend: vault.backend() }
  }

  async setHeight(height: unknown): Promise<WebVoteSettings> {
    await this.start()
    this.settings = normalizeWebVoteSettings({ ...this.settings, height })
    await this.saveSettings()
    this.emit()
    return this.settings
  }

  async signIn(input: WebVoteSignIn): Promise<WebVoteSignInResult> {
    await this.start()
    const server = parseServerAddress(String(input?.server ?? ''))
    if (server === null) {
      return {
        ok: false,
        reason: 'bad-address',
        message: 'Not an address this app can use. It must start with https://'
      }
    }
    const name = String(input?.name ?? '').trim()
    const password = String(input?.password ?? '')
    if (this.session) await this.signOut()

    // A session that outlives the app is only asked for when this machine can protect it.
    const remember = input?.remember === true && this.options.vault.canRemember()
    const answer = await callService(this.fetchImpl, {
      server,
      token: null,
      method: 'POST',
      path: '/api/session',
      body: { name, password, remember, token: true }
    })
    if (answer === null) {
      return { ok: false, reason: 'unreachable', message: `${server} does not answer.` }
    }
    if (!answer.ok) return { ok: false, reason: 'refused', message: messageOf(answer) }

    const me = (answer.data ?? {}) as { name?: unknown; role?: unknown; token?: unknown }
    if (typeof me.token !== 'string' || me.token === '') {
      return { ok: false, reason: 'refused', message: 'The service gave no session.' }
    }
    if (me.role !== 'admin') {
      // The MC's account opens a session too, and this panel can do nothing with it: give
      // it back at once rather than leave it open.
      await callService(this.fetchImpl, {
        server,
        token: me.token,
        method: 'DELETE',
        path: '/api/session'
      })
      return {
        ok: false,
        reason: 'not-admin',
        message: 'This account is the MC’s. This panel needs the admin account.'
      }
    }

    this.session = { server, token: me.token }
    this.settings = normalizeWebVoteSettings({
      ...this.settings,
      server,
      name: typeof me.name === 'string' ? me.name : name
    })
    this.state = null
    this.seenAt = null
    this.notice = null
    this.link = 'connecting'
    await this.saveSettings()
    if (remember) await this.options.vault.save(this.session)
    else await this.options.vault.clear()
    // Answers once the first state is in: the panel goes from the form to the room at once.
    await this.follow()
    return { ok: true }
  }

  async signOut(): Promise<void> {
    await this.start()
    const session = this.session
    this.dropSession(null)
    if (session) {
      // Tells the service to forget the session. If it cannot be told, the session is gone
      // from this machine all the same, and ends by itself on the service.
      await callService(this.fetchImpl, {
        server: session.server,
        token: session.token,
        method: 'DELETE',
        path: '/api/session'
      })
    }
  }

  /**
   * One admin request for the page. null: not signed in, not an admin route, or no answer.
   * After a change that was accepted, the state is asked for at once.
   */
  async request(method: unknown, path: unknown, body?: unknown): Promise<WebVoteAnswer | null> {
    await this.start()
    const session = this.session
    if (!session || !isWebVoteMethod(method) || !isAdminPath(path)) return null
    const answer = await callService(this.fetchImpl, {
      server: session.server,
      token: session.token,
      method,
      path,
      body
    })
    if (this.session !== session) return answer
    if (answer?.status === 401) {
      this.dropSession('session-ended')
    } else if (answer?.ok && method !== 'GET') {
      void this.refresh()
    }
    return answer
  }

  /** The QR code of the open room, as an address a page can show. null when there is none. */
  async roomQr(): Promise<string | null> {
    await this.start()
    const session = this.session
    if (!session) return null
    return fetchPicture(this.fetchImpl, {
      server: session.server,
      token: session.token,
      path: '/api/admin/room/qr.png'
    })
  }

  /**
   * Asks the service for the state. Never runs twice at once: called while it runs, it runs
   * once more when done, because the answer on its way may predate what caused the call.
   */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true
      return this.refreshing
    }
    this.refreshing = (async () => {
      try {
        do {
          this.refreshAgain = false
          await this.ask()
        } while (this.refreshAgain)
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }

  dispose(): void {
    this.stopFollowing()
  }

  private snapshot(): WebVoteSnapshot {
    return {
      settings: this.settings,
      link: this.link,
      account: this.session ? this.settings.name : null,
      state: this.session ? this.state : null,
      seenAt: this.session ? this.seenAt : null,
      notice: this.notice
    }
  }

  private emit(): void {
    this.options.notify(this.snapshot())
  }

  private saveSettings(): Promise<void> {
    const { settingsPath } = this.options
    const settings = this.settings
    return serialized(settingsPath, () => writeJsonAtomic(settingsPath, settings))
  }

  private async ask(): Promise<void> {
    const session = this.session
    if (!session) return
    this.asked = this.now()
    const answer = await callService(this.fetchImpl, {
      server: session.server,
      token: session.token,
      method: 'GET',
      path: '/api/admin/state'
    })
    // Signed out, or signed in again, while the question was on its way: not our answer.
    if (this.session !== session) return
    if (answer === null) {
      this.link = 'unreachable'
    } else if (answer.status === 401 || answer.status === 403) {
      // The session expired, was ended from the admin page, or is not the admin's.
      this.dropSession('session-ended')
      return
    } else if (answer.ok && isAdminState(answer.data)) {
      this.state = answer.data
      this.seenAt = this.now()
      this.link = 'online'
    } else {
      // An answer, but not the state: something else is answering at this address.
      this.link = 'unreachable'
    }
    this.emit()
  }

  private dropSession(notice: WebVoteSnapshot['notice']): void {
    this.stopFollowing()
    this.session = null
    this.state = null
    this.seenAt = null
    this.link = 'signed-out'
    this.notice = notice
    void this.options.vault.clear().catch(() => {})
    this.emit()
  }

  /**
   * Keeps the state up to date for as long as there is a session. The promise is the first
   * question's: done when the first answer (or its absence) is known.
   */
  private follow(): Promise<void> {
    this.stopFollowing()
    this.listen()
    const first = this.refresh()
    this.clock = setInterval(() => {
      this.listen()
      if (this.now() - this.asked >= (this.live ? this.safetyMs : this.pollMs)) {
        void this.refresh()
      }
    }, this.tickMs)
    // The clock alone must not keep the app from closing.
    this.clock.unref?.()
    return first
  }

  private listen(): void {
    const session = this.session
    if (this.closeStream || !session) return
    // "again" lets the service count the reconnections: its status page shows them.
    const again = this.streamOpened++ > 0 ? '?again' : ''
    this.closeStream = openEventStream({
      fetchImpl: this.fetchImpl,
      url: `${session.server}/api/admin/events${again}`,
      token: session.token,
      onState: () => {
        this.live = true
        void this.refresh()
      },
      onEnd: () => {
        this.closeStream = null
        this.live = false
        // A stream that breaks is news in itself: the service is restarting, or this session
        // has just been ended. Ask now, but not more than once a second while it stays away.
        if (this.session === session && this.now() - this.asked >= 1000) void this.refresh()
      }
    })
  }

  private stopFollowing(): void {
    if (this.clock) clearInterval(this.clock)
    this.clock = null
    this.closeStream?.()
    this.closeStream = null
    this.live = false
    this.streamOpened = 0
  }
}
