import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

// A stand-in for a WLED device, on localhost: an HTTP server that answers like WLED and
// records what it receives. The code under test uses a real connection against it, so the
// tests cover what a mock of `fetch` would not: the URL, the method, the timeout.

export interface FakeWledRequest {
  method: string
  path: string
}

export interface FakeWled {
  host: string
  httpPort: number
  // How it behaves from now on:
  // 'wled' answers like the real thing, 'silent' accepts the request and never answers,
  // 'broken' answers 500, 'stranger' answers 200 with something that is not WLED.
  behaviour: 'wled' | 'silent' | 'broken' | 'stranger'
  // What GET /json/info returns.
  info: Record<string, unknown>
  requests: FakeWledRequest[]
  stop(): Promise<void>
}

const ANSWER_DELAY_MS = 10

export async function startFakeWled(): Promise<FakeWled> {
  const fake: FakeWled = {
    host: '127.0.0.1',
    httpPort: 0,
    behaviour: 'wled',
    info: {
      ver: '16.1.0',
      name: 'Fake',
      leds: { count: 4 },
      wifi: { signal: 80, channel: 6 }
    },
    requests: [],
    async stop() {
      // Drops the connections of requests left unanswered on purpose.
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  const server: Server = createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      fake.requests.push({ method: request.method ?? '', path: request.url ?? '' })
      if (fake.behaviour === 'silent') return
      // A real device takes a moment; without it, two questions asked together would never
      // overlap here and the "one question at a time" test would pass whatever the code did.
      setTimeout(() => {
        if (fake.behaviour === 'broken') {
          response.writeHead(500).end()
          return
        }
        if (request.method === 'GET' && request.url === '/' && fake.behaviour === 'wled') {
          // The interface itself, reduced to a title. Like WLED, it is served without any
          // header that would forbid showing it inside another page.
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          response.end(`<!doctype html><title>WLED</title><h1>${String(fake.info.name)}</h1>`)
          return
        }
        response.writeHead(200, { 'Content-Type': 'application/json' })
        if (fake.behaviour === 'stranger') {
          response.end(JSON.stringify({ router: 'TL-WR841N' }))
        } else if (request.method === 'GET' && request.url === '/json/info') {
          response.end(JSON.stringify(fake.info))
        } else {
          response.end(JSON.stringify({ error: 9 }))
        }
      }, ANSWER_DELAY_MS)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, fake.host, resolve))
  fake.httpPort = (server.address() as AddressInfo).port
  return fake
}
