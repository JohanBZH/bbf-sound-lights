import { createServer, type Server, type ServerResponse } from 'http'
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_WEB_VOTE_SETTINGS, type WebVoteSnapshot } from '../../shared/types/webVote'
import { createMemoryVault } from './sessionVault'
import { WebVoteService } from './webVoteService'

// What the real service cannot be made to do on demand: fall silent, come back, fail. A
// stand-in on localhost that answers what the test tells it to. The contract itself (routes,
// shapes, sign-in) is checked against the real service in webVoteService.real.test.ts.

const STATE = {
  version: 1,
  room: null,
  question: null,
  lastResult: null,
  waiting: [],
  proposals: [],
  mc: null
}

let server: Server
let url: string
let dir: string
let requests: string[]
let streams: ServerResponse[]
// What the stand-in does for the state: 'ok', 'fail' (502) or 'signed-out' (401).
let mode: 'ok' | 'fail' | 'signed-out'
let version: number
let service: WebVoteService | null
let snapshots: WebVoteSnapshot[]

const last = (): WebVoteSnapshot => snapshots[snapshots.length - 1]

async function until(what: string, test: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!test()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`)
    await new Promise((wait) => setTimeout(wait, 10))
  }
}

function panel(vault = createMemoryVault(true)): WebVoteService {
  service = new WebVoteService({
    settingsPath: join(dir, 'settings.json'),
    vault,
    notify: (snapshot) => snapshots.push(snapshot),
    pollMs: 60,
    safetyMs: 200,
    tickMs: 20
  })
  return service
}

const signIn = (target: WebVoteService): ReturnType<WebVoteService['signIn']> =>
  target.signIn({ server: url, name: 'regie', password: 'un mot de passe long', remember: true })

beforeEach(async () => {
  requests = []
  streams = []
  mode = 'ok'
  version = 1
  service = null
  snapshots = []
  dir = await mkdtemp(join(tmpdir(), 'bbf-vote-service-'))
  server = createServer((request, response) => {
    const route = `${request.method} ${request.url}`
    requests.push(route)
    const json = (status: number, data: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    }
    if (route === 'POST /api/session')
      return json(200, { name: 'regie', role: 'admin', token: 'T' })
    if (route === 'DELETE /api/session') return void response.writeHead(204).end()
    if (request.url?.startsWith('/api/admin/events')) {
      if (mode !== 'ok') return void response.writeHead(mode === 'fail' ? 502 : 401).end()
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('retry: 2000\n\n')
      streams.push(response)
      return
    }
    if (route === 'GET /api/admin/state') {
      if (mode === 'fail') return void response.writeHead(502).end()
      if (mode === 'signed-out') return json(401, { error: 'not_signed_in', message: 'x' })
      return json(200, { ...STATE, version })
    }
    if (route === 'POST /api/admin/room') {
      version++
      return json(200, {})
    }
    json(404, { error: 'not_found', message: 'x' })
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  // "localhost": the only name plain http is accepted for.
  url = `http://localhost:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  service?.dispose()
  server.closeAllConnections()
  await new Promise((closed) => server.close(closed))
  await rm(dir, { recursive: true, force: true })
})

const count = (route: string): number => requests.filter((seen) => seen === route).length

describe('WebVoteService', () => {
  it('starts signed out, with defaults, and without a request', async () => {
    const snapshot = await panel().getSnapshot()
    expect(snapshot).toMatchObject({
      link: 'signed-out',
      account: null,
      state: null,
      settings: { server: 'https://missgameever.fun', name: '', height: 340 }
    })
    // The default address is only what the form starts with: nothing is sent to it.
    expect(requests).toEqual([])
  })

  it('refuses an address it would not send a password to, before sending anything', async () => {
    const target = panel()
    for (const address of ['http://vote.example', 'ftp://x', '', 'https://a:b@vote.example']) {
      expect(
        await target.signIn({ server: address, name: 'regie', password: 'x', remember: true })
      ).toMatchObject({ ok: false, reason: 'bad-address' })
    }
    expect(requests).toEqual([])
  })

  it('keeps the address and the name in the settings file, never the password or the session', async () => {
    await signIn(panel())
    const text = await readFile(join(dir, 'settings.json'), 'utf-8')
    expect(JSON.parse(text)).toEqual({ server: url, name: 'regie', height: 340 })
    expect(text).not.toContain('un mot de passe long')
    expect(text).not.toContain('"T"')
  })

  it('the height is bounded and saved; the rest of the settings is kept', async () => {
    const target = panel()
    await signIn(target)
    expect((await target.setHeight(512)).height).toBe(512)
    expect((await target.setHeight(3)).height).toBe(220)
    expect((await target.setHeight('tall')).height).toBe(340)
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf-8'))).toMatchObject({
      server: url,
      name: 'regie'
    })
  })

  it('a damaged settings file gives the defaults', async () => {
    await writeFile(join(dir, 'settings.json'), '{ not json')
    expect((await panel().getSnapshot()).settings).toEqual(DEFAULT_WEB_VOTE_SETTINGS)
  })

  it('asks for the state once at the sign-in, then each time the stream says so', async () => {
    const target = panel()
    await signIn(target)
    expect(count('GET /api/admin/state')).toBe(1)

    await until('the stream', () => streams.length === 1)
    streams[0].write('id: 1\nevent: state\ndata: {"version":1}\n\n')
    await until('the question the stream asked for', () => count('GET /api/admin/state') === 2)

    version = 5
    streams[0].write('id: 5\nevent: state\ndata: {"version":5}\n\n')
    await until('the new state', () => last().state?.version === 5)
    expect(count('GET /api/admin/state')).toBe(3)
  })

  it('asks again after its own change, without waiting for the stream', async () => {
    const target = panel()
    await signIn(target)
    expect(last().state?.version).toBe(1)
    expect(await target.request('POST', '/api/admin/room', { name: 'Essai' })).toMatchObject({
      ok: true
    })
    await until('the state after the change', () => last().state?.version === 2)
  })

  it('never sends the session to a path that is not an admin route', async () => {
    const target = panel()
    await signIn(target)
    const before = requests.length
    for (const path of ['/api/me', '/api/admin/../session', '//evil.example/api/admin/x', 42]) {
      expect(await target.request('GET', path)).toBeNull()
    }
    expect(await target.request('CONNECT', '/api/admin/state')).toBeNull()
    expect(requests.length).toBe(before)
  })

  it('says unreachable when the service fails, keeps the last state, and comes back by itself', async () => {
    const target = panel()
    await signIn(target)
    await until('online', () => last().link === 'online')
    const seenAt = last().seenAt
    await until('the stream', () => streams.length === 1)

    mode = 'fail'
    streams[0].destroy()
    await until('unreachable', () => last().link === 'unreachable')
    // What was last seen is still there to read, with its time.
    expect(last().state?.version).toBe(1)
    expect(last().seenAt).toBe(seenAt)
    expect(last().account).toBe('regie')

    // Nobody presses anything: the clock asks again.
    version = 9
    mode = 'ok'
    await until('online again', () => last().link === 'online' && last().state?.version === 9)
    // And the stream is opened again, marked as a reconnection.
    await until('a second stream', () => requests.includes('GET /api/admin/events?again'))
  })

  it('polls while the stream has not spoken, and slows down once it has', async () => {
    const target = panel()
    await signIn(target)
    await until('the stream', () => streams.length === 1)
    // The stream is open but silent (something on the way holds it back): the clock asks.
    await until('polling', () => count('GET /api/admin/state') >= 4)

    streams[0].write('id: 1\nevent: state\ndata: {"version":1}\n\n')
    await new Promise((wait) => setTimeout(wait, 100))
    const asked = count('GET /api/admin/state')
    await new Promise((wait) => setTimeout(wait, 150))
    // 150 ms at one question every 60 ms would be two more; at one every 200 ms, one at most.
    expect(count('GET /api/admin/state') - asked).toBeLessThanOrEqual(1)
  })

  it('drops the session when the service no longer knows it', async () => {
    const vault = createMemoryVault(true)
    const target = panel(vault)
    await signIn(target)
    expect(vault.held).toEqual({ server: url, token: 'T' })

    mode = 'signed-out'
    await target.refresh()

    expect(last()).toMatchObject({
      link: 'signed-out',
      notice: 'session-ended',
      state: null,
      account: null
    })
    expect(vault.held).toBeNull()
    // The form is filled for the next sign-in.
    expect(last().settings).toMatchObject({ server: url, name: 'regie' })
    // And nothing is asked any more.
    const asked = requests.length
    await new Promise((wait) => setTimeout(wait, 150))
    expect(requests.length).toBe(asked)
  })

  it('stops asking once disposed', async () => {
    const target = panel()
    await signIn(target)
    await until('the stream', () => streams.length === 1)
    target.dispose()
    await new Promise((wait) => setTimeout(wait, 50))
    const asked = requests.length
    await new Promise((wait) => setTimeout(wait, 200))
    expect(requests.length).toBe(asked)
  })

  it('signing out works even when the service cannot be told', async () => {
    const vault = createMemoryVault(true)
    const target = panel(vault)
    await signIn(target)
    mode = 'fail'
    server.closeAllConnections()
    await target.signOut()
    expect(last()).toMatchObject({ link: 'signed-out', notice: null })
    expect(vault.held).toBeNull()
  })
})
