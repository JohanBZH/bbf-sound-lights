import type { LightLinkStatus } from '../shared/types/lights'
import { parseWledInfo } from '../shared/lights/wled'
import type { WledAddress } from '../shared/lights/lightsSettings'

// How long the question may take. Short on purpose: on a local network WLED answers in a few
// milliseconds, so two seconds of silence already means the link is gone.
export const WLED_TIMEOUT_MS = 2000

function describeFailure(error: unknown, timeoutMs: number): string {
  if (!(error instanceof Error)) return String(error)
  if (error.name === 'TimeoutError') return `no answer within ${timeoutMs} ms`
  // fetch reports every network failure as "fetch failed"; the reason is in the cause
  // (ECONNREFUSED: nothing listens there; EHOSTUNREACH: no such machine on the network).
  const code = (error.cause as { code?: unknown } | undefined)?.code
  return typeof code === 'string' ? `no connection (${code})` : error.message
}

/**
 * Asks the device at this address whether it is there and whether it is WLED: one HTTP
 * request (GET /json/info), an answer or a timeout. Never rejects: "no" is an answer, and it
 * comes with a short reason meant for the status line.
 */
export async function askWled(
  { host, port }: WledAddress,
  timeoutMs = WLED_TIMEOUT_MS
): Promise<LightLinkStatus> {
  try {
    const response = await fetch(`http://${host}:${port}/json/info`, {
      // Covers the whole exchange, the reading of the answer included.
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const device = parseWledInfo((await response.json()) as unknown)
    // Something else answers HTTP at this address: the router's own page, for one.
    return device
      ? { reachable: true, device }
      : { reachable: false, error: `${host} answers, but not as WLED` }
  } catch (error) {
    return { reachable: false, error: describeFailure(error, timeoutMs) }
  }
}
