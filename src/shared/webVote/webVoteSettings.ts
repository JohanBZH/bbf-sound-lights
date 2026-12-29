import {
  DEFAULT_WEB_VOTE_SETTINGS,
  WEB_VOTE_HEIGHT_LIMITS,
  type WebVoteMethod,
  type WebVoteSettings
} from '../types/webVote'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Reads the address of the service as the operator typed it and returns it in its plain form,
 * "https://host" (with ":port" when there is one), or null when it is not acceptable.
 *
 * "vote.example" alone is completed with https. Plain http is refused, because the password
 * and the session would cross the network readable by anyone on the way. The one exception
 * is this machine itself (localhost), where nothing crosses any network: that is how the
 * service is tried during development. An address carrying a name and a password
 * ("https://me:secret@host") is refused too: that is not where they go.
 */
export function parseServerAddress(text: string): string | null {
  const typed = text.trim()
  if (typed === '') return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  if (url.username !== '' || url.password !== '' || url.hostname === '') return null
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.origin
  return null
}

/** "vote.example" for "https://vote.example": what the public types on a phone. */
export function hostOfServer(server: string): string {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

const NAME_MAX = 40

/**
 * Accepts anything (a hand-edited file, a renderer payload) and returns valid settings: an
 * acceptable address or none, a short name, a height inside its limits.
 */
export function normalizeWebVoteSettings(raw: unknown): WebVoteSettings {
  const input = (raw ?? {}) as { server?: unknown; name?: unknown; height?: unknown }
  const { min, max } = WEB_VOTE_HEIGHT_LIMITS
  return {
    server:
      (typeof input.server === 'string' ? parseServerAddress(input.server) : null) ??
      DEFAULT_WEB_VOTE_SETTINGS.server,
    name: typeof input.name === 'string' ? input.name.trim().slice(0, NAME_MAX) : '',
    height:
      typeof input.height === 'number' && Number.isFinite(input.height)
        ? Math.min(max, Math.max(min, Math.round(input.height)))
        : DEFAULT_WEB_VOTE_SETTINGS.height
  }
}

const METHODS: readonly string[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

export function isWebVoteMethod(value: unknown): value is WebVoteMethod {
  return typeof value === 'string' && METHODS.includes(value)
}

/**
 * Whether `path` is one the panel may ask for: an admin route of the service, written plainly.
 *
 * The main process adds the session to whatever it sends, so it does not send to anything a
 * caller hands it. No "..", no "//", no "\" and nothing that is not a path: none of these can
 * turn "/api/admin/…" into another place once joined to the server's address.
 */
export function isAdminPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    /^\/api\/admin\/[A-Za-z0-9/_.-]*(\?[A-Za-z0-9=&_.-]*)?$/.test(path) &&
    !path.includes('..') &&
    !path.includes('//')
  )
}
