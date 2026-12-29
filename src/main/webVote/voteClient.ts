import type { WebVoteAnswer, WebVoteMethod } from '../../shared/types/webVote'

// One request to the web vote service, from the main process.
//
// Why here and not in the page: the session must be added to every request, and the page is
// the part of the app that displays things typed by other people (questions, proposals). The
// page's security policy does not let it talk to the network at all; it asks the main
// process, which holds the session and decides where it goes.

export type FetchLike = typeof fetch

export const REQUEST_TIMEOUT_MS = 8000

// A QR code is a few kilobytes. Anything much larger is not one.
const PICTURE_MAX_BYTES = 256 * 1024

interface Call {
  server: string
  token: string | null
  method: WebVoteMethod
  path: string
  body?: unknown
  timeoutMs?: number
}

function headersOf(token: string | null, hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token !== null) headers.Authorization = `Bearer ${token}`
  if (hasBody) headers['Content-Type'] = 'application/json'
  return headers
}

/**
 * Sends one request and answers { status, ok, data }, or null when the service could not be
 * reached, took too long or failed (a 5xx). null means "say the connection is lost";
 * anything else is an answer to act on, refusals included.
 */
export async function callService(
  fetchImpl: FetchLike,
  { server, token, method, path, body, timeoutMs = REQUEST_TIMEOUT_MS }: Call
): Promise<WebVoteAnswer | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(server + path, {
      method,
      headers: headersOf(token, body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      // The session goes to the address the operator typed and nowhere else: an answer that
      // says "ask over there instead" is treated as a failure, not followed.
      redirect: 'error',
      signal: controller.signal
    })
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      // No body (204), or an error page from something on the way: the status is enough.
    }
    return response.status >= 500 ? null : { status: response.status, ok: response.ok, data }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Fetches a PNG and returns it as a `data:` address a page can show, or null. */
export async function fetchPicture(
  fetchImpl: FetchLike,
  { server, token, path, timeoutMs = REQUEST_TIMEOUT_MS }: Omit<Call, 'method' | 'body'>
): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(server + path, {
      headers: { ...headersOf(token, false), Accept: 'image/png' },
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal
    })
    if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('image/png')) {
      return null
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0 || bytes.length > PICTURE_MAX_BYTES) return null
    return `data:image/png;base64,${bytes.toString('base64')}`
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
