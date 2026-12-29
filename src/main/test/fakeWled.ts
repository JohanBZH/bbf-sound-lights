import { createSocket, type Socket } from 'dgram'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

// A stand-in for a WLED device, on localhost: an HTTP server and a UDP socket that answer
// like WLED and record what they receive. The driver under test uses real sockets against
// it, so the tests cover what a mock of `fetch` would not: the URL, the headers, the bytes.

export interface FakeWledRequest {
  method: string
  path: string
  // The parsed JSON body; undefined for a request without one.
  body: unknown
}

export interface FakeWled {
  host: string
  httpPort: number
  udpPort: number
  // How the HTTP side behaves from now on:
  // 'wled' answers like the real thing, 'silent' accepts the request and never answers,
  // 'broken' answers 500, 'stranger' answers 200 with something that is not WLED,
  // 'refusing' answers a state change with {"success":false}.
  behaviour: 'wled' | 'silent' | 'broken' | 'stranger' | 'refusing'
  // What GET /json/info returns.
  info: Record<string, unknown>
  requests: FakeWledRequest[]
  // The highest number of requests that were being served at the same moment.
  mostRequestsAtOnce: number
  datagrams: Buffer[]
  /** Resolves with the next datagram to arrive (or one that arrived and was not yet taken). */
  nextDatagram(): Promise<Buffer>
  stop(): Promise<void>
}

const ANSWER_DELAY_MS = 10

export async function startFakeWled(): Promise<FakeWled> {
  const taken = { count: 0 }
  const waiting: ((datagram: Buffer) => void)[] = []
  let inFlight = 0

  const fake: FakeWled = {
    host: '127.0.0.1',
    httpPort: 0,
    udpPort: 0,
    behaviour: 'wled',
    info: {
      ver: '16.1.0',
      name: 'Fake',
      leds: { count: 4 },
      live: false,
      wifi: { signal: 80, channel: 6 }
    },
    requests: [],
    mostRequestsAtOnce: 0,
    datagrams: [],
    nextDatagram() {
      if (taken.count < fake.datagrams.length) {
        return Promise.resolve(fake.datagrams[taken.count++])
      }
      return new Promise((resolve) => waiting.push(resolve))
    },
    async stop() {
      // Drops the connections of requests left unanswered on purpose.
      server.closeAllConnections()
      await Promise.all([
        new Promise<void>((resolve) => server.close(() => resolve())),
        new Promise<void>((resolve) => udp.close(() => resolve()))
      ])
    }
  }

  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf-8')
      fake.requests.push({
        method: request.method ?? '',
        path: request.url ?? '',
        body: text === '' ? undefined : (JSON.parse(text) as unknown)
      })
      if (fake.behaviour === 'silent') return
      inFlight++
      fake.mostRequestsAtOnce = Math.max(fake.mostRequestsAtOnce, inFlight)
      // A real device takes a moment; without it, requests sent together would never overlap
      // here and the "one at a time" test would pass whatever the driver did.
      setTimeout(() => {
        inFlight--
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
        } else if (request.method === 'POST' && request.url === '/json/state') {
          response.end(JSON.stringify({ success: fake.behaviour !== 'refusing' }))
        } else {
          response.end(JSON.stringify({ error: 9 }))
        }
      }, ANSWER_DELAY_MS)
    })
  })

  const udp: Socket = createSocket('udp4')
  udp.on('message', (datagram) => {
    fake.datagrams.push(datagram)
    const next = waiting.shift()
    if (next) {
      taken.count++
      next(datagram)
    }
  })

  await Promise.all([
    new Promise<void>((resolve) => server.listen(0, fake.host, resolve)),
    new Promise<void>((resolve) => udp.bind(0, fake.host, resolve))
  ])
  fake.httpPort = (server.address() as AddressInfo).port
  fake.udpPort = udp.address().port
  return fake
}
