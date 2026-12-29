import { createSocket, type Socket } from 'dgram'
import type { LightLinkStatus, Rgb } from '../shared/types/lights'
import {
  WLED_UDP_PORT,
  encodeDrgb,
  parseWledInfo,
  type WledStatePatch
} from '../shared/lights/wled'

export interface WledDriverOptions {
  // An IPv4 address, the one reserved for the ESP32 on the router.
  host: string
  httpPort?: number
  udpPort?: number
  // How long WLED keeps a streamed frame after the last one before it returns to its own look.
  holdSeconds?: number
  // How long a request may take. Short on purpose: on a local network WLED answers in a few
  // milliseconds, so two seconds of silence already means the link is gone.
  requestTimeoutMs?: number
}

const DEFAULT_HOLD_SECONDS = 2
const DEFAULT_REQUEST_TIMEOUT_MS = 2000

function describeFailure(error: unknown, timeoutMs: number): string {
  if (!(error instanceof Error)) return String(error)
  if (error.name === 'TimeoutError') return `no answer within ${timeoutMs} ms`
  // fetch reports every network failure as "fetch failed"; the reason is in the cause
  // (ECONNREFUSED: nothing listens there; EHOSTUNREACH: no such machine on the network).
  const code = (error.cause as { code?: unknown } | undefined)?.code
  return typeof code === 'string' ? `no connection (${code})` : error.message
}

/**
 * Talks to one WLED device, over the two channels WLED offers.
 *
 * UDP for frames (`show`): one datagram per frame, no connection, no answer. Nothing tells
 * the sender whether it arrived, which is fine for a stream, where the next frame is 25 to
 * 100 ms away and a late frame is worth less than a missing one.
 *
 * HTTP for everything that must be known to have worked (`status`, `setState`): a request,
 * an answer, a timeout. Requests go out one at a time, as WLED's documentation asks: the
 * ESP32 has little memory and serves parallel requests badly.
 */
export class WledDriver {
  private readonly host: string
  private readonly baseUrl: string
  private readonly udpPort: number
  private readonly holdSeconds: number
  private readonly requestTimeoutMs: number
  private readonly socket: Socket
  // The tail of the request queue. It never rejects: a failed request must not block the next.
  private queue: Promise<void> = Promise.resolve()
  private closed = false

  constructor(options: WledDriverOptions) {
    this.host = options.host
    this.baseUrl = `http://${options.host}:${options.httpPort ?? 80}`
    this.udpPort = options.udpPort ?? WLED_UDP_PORT
    this.holdSeconds = options.holdSeconds ?? DEFAULT_HOLD_SECONDS
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.socket = createSocket('udp4')
    // An 'error' event nobody listens to is thrown, and would take the main process down.
    this.socket.on('error', () => undefined)
  }

  /**
   * Sends one frame: a colour per LED, from the first. Fire and forget: it never throws and
   * never waits, and a frame that gets lost is simply replaced by the next one.
   */
  show(frame: readonly Rgb[]): void {
    if (this.closed) return
    try {
      // The callback receives send errors (network down, no route). They are dropped: the
      // link's health is read from HTTP, and a stream has nothing to retry.
      this.socket.send(encodeDrgb(frame, this.holdSeconds), this.udpPort, this.host, () => {})
    } catch {
      // Thrown synchronously for a port or address that cannot be used at all. Same answer:
      // the lights never stop the show.
    }
  }

  /** Asks the device whether it is there. Never rejects: "no" is an answer. */
  async status(): Promise<LightLinkStatus> {
    try {
      const device = parseWledInfo(await this.request('GET', '/json/info'))
      if (device) return { reachable: true, device }
      return { reachable: false, error: `${this.host} answers, but not as WLED` }
    } catch (error) {
      return { reachable: false, error: describeFailure(error, this.requestTimeoutMs) }
    }
  }

  /** Changes the given fields of WLED's state. Rejects with a short reason when it fails. */
  async setState(patch: WledStatePatch): Promise<void> {
    let answer: unknown
    try {
      answer = await this.request('POST', '/json/state', patch)
    } catch (error) {
      throw new Error(describeFailure(error, this.requestTimeoutMs))
    }
    if ((answer as { success?: unknown } | null)?.success !== true) {
      throw new Error(`${this.host} did not accept the change`)
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    // Let the request in flight finish (its timeout bounds the wait); queued ones give up.
    await this.queue
    await new Promise<void>((resolve) => this.socket.close(() => resolve()))
  }

  private request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const run = async (): Promise<unknown> => {
      if (this.closed) throw new Error('the lights connection is closed')
      const response = await fetch(this.baseUrl + path, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        // Covers the whole exchange, the reading of the answer included.
        signal: AbortSignal.timeout(this.requestTimeoutMs)
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return (await response.json()) as unknown
    }
    const result = this.queue.then(run)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
}
