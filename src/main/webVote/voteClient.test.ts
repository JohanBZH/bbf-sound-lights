import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import type { AddressInfo } from 'net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { callService, fetchPicture } from './voteClient'

// Against a real HTTP server on localhost: what matters here is what goes on the wire.

let server: Server
let url: string
let handle: (request: IncomingMessage, response: ServerResponse, body: string) => void
let seen: { method?: string; url?: string; headers: IncomingMessage['headers']; body: string }[]

beforeEach(async () => {
  seen = []
  handle = (_request, response) => response.writeHead(204).end()
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, headers: request.headers, body })
      handle(request, response, body)
    })
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((closed) => server.close(closed))
})

const json = (response: ServerResponse, status: number, data: unknown): void => {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
}

describe('callService', () => {
  it('sends the session in a header, and the body as JSON', async () => {
    handle = (_request, response) => json(response, 200, { ok: 1 })
    const answer = await callService(fetch, {
      server: url,
      token: 'the-session',
      method: 'POST',
      path: '/api/admin/questions',
      body: { text: 'Q ?', options: ['A', 'B'] }
    })
    expect(answer).toEqual({ status: 200, ok: true, data: { ok: 1 } })
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/api/admin/questions' })
    expect(seen[0].headers.authorization).toBe('Bearer the-session')
    expect(seen[0].headers['content-type']).toBe('application/json')
    expect(JSON.parse(seen[0].body)).toEqual({ text: 'Q ?', options: ['A', 'B'] })
    // No cookie: a session in a header is not something a web page can be tricked into
    // sending, which is why the service accepts it without the same-site check.
    expect(seen[0].headers.cookie).toBeUndefined()
  })

  it('sends no session before the sign-in', async () => {
    await callService(fetch, { server: url, token: null, method: 'POST', path: '/api/session' })
    expect(seen[0].headers.authorization).toBeUndefined()
  })

  it('gives a refusal back as an answer, with what the service said', async () => {
    handle = (_request, response) => json(response, 409, { error: 'room_open', message: 'x' })
    expect(
      await callService(fetch, { server: url, token: 't', method: 'POST', path: '/api/admin/room' })
    ).toEqual({ status: 409, ok: false, data: { error: 'room_open', message: 'x' } })
  })

  it('an answer without a body is an answer', async () => {
    expect(
      await callService(fetch, { server: url, token: 't', method: 'DELETE', path: '/api/session' })
    ).toEqual({ status: 204, ok: true, data: null })
  })

  it('counts a failing service, a silent one and an absent one as no answer', async () => {
    handle = (_request, response) => response.writeHead(502).end('Bad gateway')
    const call = { server: url, token: 't', method: 'GET', path: '/api/admin/state' } as const
    expect(await callService(fetch, call)).toBeNull()

    handle = () => {
      // Never answers.
    }
    expect(await callService(fetch, { ...call, timeoutMs: 80 })).toBeNull()

    expect(await callService(fetch, { ...call, server: 'http://127.0.0.1:9' })).toBeNull()
  })

  it('does not follow a redirection: the session goes nowhere else', async () => {
    let elsewhere = 0
    handle = (request, response) => {
      if (request.url === '/elsewhere') {
        elsewhere++
        json(response, 200, {})
      } else {
        response.writeHead(307, { Location: '/elsewhere' }).end()
      }
    }
    expect(
      await callService(fetch, { server: url, token: 't', method: 'GET', path: '/api/admin/state' })
    ).toBeNull()
    expect(elsewhere).toBe(0)
  })
})

describe('fetchPicture', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex')
  const ask = (): Promise<string | null> =>
    fetchPicture(fetch, { server: url, token: 'the-session', path: '/api/admin/room/qr.png' })

  it('gives a PNG back as an address a page can show', async () => {
    handle = (_request, response) =>
      response.writeHead(200, { 'Content-Type': 'image/png' }).end(PNG)
    expect(await ask()).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(seen[0].headers.authorization).toBe('Bearer the-session')
  })

  it('gives nothing for a refusal, for something that is not a PNG, or for something huge', async () => {
    handle = (_request, response) => json(response, 409, { error: 'no_room' })
    expect(await ask()).toBeNull()

    handle = (_request, response) =>
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<script>1</script>')
    expect(await ask()).toBeNull()

    handle = (_request, response) =>
      response.writeHead(200, { 'Content-Type': 'image/png' }).end(Buffer.alloc(300 * 1024))
    expect(await ask()).toBeNull()
  })
})
