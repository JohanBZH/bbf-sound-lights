import type { FetchLike } from './voteClient'

// The service's event stream (server-sent events): one HTTP response that never ends, to
// which the service adds a few lines each time the state changes. A browser page reads it
// with EventSource; the main process has no EventSource, and it needs to send the session
// in a header, which EventSource cannot do. So the stream is read by hand here. The format
// is plain text: "field: value" lines, an empty line ends an event, a line starting with ":"
// is a comment (the service sends one every 20 seconds so that nothing on the way closes a
// quiet connection).
//
// The stream only ever says "the state changed, ask for it". Losing it costs a few seconds
// (the caller asks on a timer in any case), never a wrong state.

// The service writes at least every 20 seconds. Twice that with nothing, and the connection
// is dead whatever it claims: a laptop that changed network does not always notice.
export const STREAM_IDLE_MS = 45_000

interface StreamOptions {
  fetchImpl: FetchLike
  url: string
  token: string
  /** A `state` event arrived. */
  onState: () => void
  /**
   * The stream ended by itself: refused (the HTTP status), cut or silent (null). Not called
   * when the caller closes it.
   */
  onEnd: (status: number | null) => void
  idleMs?: number
}

/** Splits what has arrived into whole events, and returns what is left of an unfinished one. */
export function takeEvents(buffer: string): { events: string[]; rest: string } {
  const parts = buffer.split(/\r?\n\r?\n/)
  const rest = parts.pop() ?? ''
  return { events: parts.filter((part) => part !== ''), rest }
}

/** The name of an event: its "event:" line. An event without one is a "message". */
export function eventName(event: string): string | null {
  let name: string | null = null
  let hasField = false
  for (const line of event.split(/\r?\n/)) {
    if (line === '' || line.startsWith(':')) continue
    hasField = true
    if (line.startsWith('event:')) name = line.slice('event:'.length).trim()
  }
  // Only comments (a ping): not an event.
  if (!hasField) return null
  return name ?? 'message'
}

/** Opens the stream and returns the function that closes it. */
export function openEventStream({
  fetchImpl,
  url,
  token,
  onState,
  onEnd,
  idleMs = STREAM_IDLE_MS
}: StreamOptions): () => void {
  const controller = new AbortController()
  let closed = false
  let idle: ReturnType<typeof setTimeout> | null = null

  const end = (status: number | null): void => {
    if (closed) return
    closed = true
    if (idle) clearTimeout(idle)
    controller.abort()
    onEnd(status)
  }
  const heard = (): void => {
    if (idle) clearTimeout(idle)
    idle = setTimeout(() => end(null), idleMs)
  }

  const read = async (): Promise<void> => {
    heard()
    const response = await fetchImpl(url, {
      headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal
    })
    if (!response.ok || !response.body) {
      end(response.ok ? null : response.status)
      return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      heard()
      buffer += decoder.decode(value, { stream: true })
      const { events, rest } = takeEvents(buffer)
      buffer = rest
      for (const event of events) {
        if (eventName(event) === 'state' && !closed) onState()
      }
    }
    end(null)
  }

  read().catch(() => end(null))

  return () => {
    if (closed) return
    closed = true
    if (idle) clearTimeout(idle)
    controller.abort()
  }
}
