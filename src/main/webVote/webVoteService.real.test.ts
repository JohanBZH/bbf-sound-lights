import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { AdminState, WebVoteSnapshot } from '../../shared/types/webVote'
import {
  ADMIN,
  goIsAvailable,
  startRealVoteServer,
  type RealVoteServer
} from '../test/realVoteServer'
import { createMemoryVault } from './sessionVault'
import { WebVoteService } from './webVoteService'

// The panel's main-process side against the real service: sign-in, the session in a header,
// the event stream read by hand, the admin routes. Skipped on a machine without Go.
//
// The service counts sign-in attempts per address (ten at once, then one every 30 seconds),
// and every test here comes from the same address. So the suite signs in as few times as it
// can: one panel is shared by the tests that only need "a panel that is signed in", and one
// session stands for "somebody else". Count the sign-ins before adding a test: 8 of 10 used.

const available = await goIsAvailable()

const MC = { name: 'maitresse', password: 'un autre mot de passe' }
// Longer than the suite: what a panel learns here, it learns from the event stream or from
// the question it asks after its own change, never from the clock.
const NEVER_MS = 600_000

interface Panel {
  service: WebVoteService
  snapshots: WebVoteSnapshot[]
  last(): WebVoteSnapshot
  state(): AdminState | null
}

async function until(what: string, test: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!test()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`)
    await new Promise((wait) => setTimeout(wait, 20))
  }
}

describe.skipIf(!available)('WebVoteService against the real service', () => {
  let server: RealVoteServer
  let dir: string
  // The admin page in a browser, on another machine.
  let elsewhere: string
  // Signed in once, used by every test that does not sign in or out itself.
  let shared: Panel
  const panels: Panel[] = []
  let settingsFiles = 0

  function panel(vault = createMemoryVault(true), settingsPath?: string): Panel {
    const snapshots: WebVoteSnapshot[] = []
    const made: Panel = {
      snapshots,
      service: new WebVoteService({
        settingsPath: settingsPath ?? join(dir, `settings-${settingsFiles++}.json`),
        vault,
        notify: (snapshot) => snapshots.push(snapshot),
        pollMs: NEVER_MS,
        safetyMs: NEVER_MS,
        tickMs: 50
      }),
      last: () => snapshots[snapshots.length - 1],
      state: () => snapshots[snapshots.length - 1]?.state ?? null
    }
    panels.push(made)
    return made
  }

  /** The sessions the service holds, as its admin page lists them. */
  async function devices(): Promise<{ id: number; role: string; remembered: boolean }[]> {
    const { data } = await server.call('GET', '/api/admin/devices', { token: elsewhere })
    return (data as { devices: { id: number; role: string; remembered: boolean }[] }).devices
  }

  const signIn = (target: Panel, remember = true): ReturnType<WebVoteService['signIn']> =>
    target.service.signIn({ server: server.url, ...ADMIN, remember })

  beforeAll(async () => {
    server = await startRealVoteServer()
    dir = await mkdtemp(join(tmpdir(), 'bbf-vote-panel-'))
    elsewhere = await server.signIn(ADMIN.name, ADMIN.password) // sign-in 1
    shared = panel()
    expect(await signIn(shared)).toEqual({ ok: true }) // sign-in 2
  }, 180_000)

  afterEach(async () => {
    // Each test starts from a service without a room.
    await server.call('DELETE', '/api/admin/room', { token: elsewhere })
    await until('no room', () => shared.state()?.room === null)
  })

  afterAll(async () => {
    for (const { service } of panels) service.dispose()
    await server?.stop()
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('is online after the sign-in, with the state of a service where nothing is open', () => {
    expect(shared.last()).toMatchObject({ link: 'online', account: ADMIN.name, notice: null })
    expect(shared.state()).toMatchObject({ room: null, question: null, waiting: [] })
  })

  it('runs a room from opening to result', async () => {
    const { service, state } = shared
    const opened = await service.request('POST', '/api/admin/room', { name: 'Essai', limit: 20 })
    expect(opened).toMatchObject({ ok: true })
    await until('the room in the state', () => state()?.room?.name === 'Essai')
    expect(state()?.room?.code).toMatch(/^\d{6}$/)

    const added = await service.request('POST', '/api/admin/questions', {
      text: 'Le dragon est-il épargné ?',
      options: ['Oui', 'Non']
    })
    expect(added?.ok).toBe(true)
    await until('the question waiting', () =>
      Boolean(state()?.waiting.some((question) => question.text.startsWith('Le dragon')))
    )
    const id = state()!.waiting.find((question) => question.text.startsWith('Le dragon'))!.id

    expect((await service.request('POST', `/api/admin/questions/${id}/push`))?.ok).toBe(true)
    await until('the question live', () => state()?.question?.id === id)
    expect(state()?.question).toMatchObject({ counts: [0, 0], votes: 0 })

    expect((await service.request('POST', `/api/admin/questions/${id}/close`))?.ok).toBe(true)
    await until('the result', () => state()?.lastResult?.id === id)
    expect(state()?.lastResult).toMatchObject({ status: 'closed', outcome: { kind: 'none' } })
    expect(state()?.question).toBeNull()
  })

  it('a refusal of the service is an answer, with its code', async () => {
    const { service } = shared
    expect((await service.request('POST', '/api/admin/room', { name: 'Un' }))?.ok).toBe(true)
    const second = await service.request('POST', '/api/admin/room', { name: 'Deux' })
    expect(second).toMatchObject({ status: 409, ok: false, data: { error: 'room_open' } })
  })

  it('learns from the event stream what somebody else changed', async () => {
    const before = shared.snapshots.length
    await server.call('POST', '/api/admin/room', { token: elsewhere, body: { name: 'Ailleurs' } })
    await until('the room opened elsewhere', () => shared.state()?.room?.name === 'Ailleurs')
    expect(shared.snapshots.length).toBeGreaterThan(before)
  })

  it('fetches the QR code of the room as a picture a page can show', async () => {
    const { service } = shared
    expect(await service.roomQr()).toBeNull()
    await service.request('POST', '/api/admin/room', { name: 'Essai' })
    expect(await service.roomQr()).toMatch(/^data:image\/png;base64,iVBOR/)
  })

  it('only sends admin routes, written plainly', async () => {
    const { service } = shared
    expect(await service.request('GET', '/api/me')).toBeNull()
    expect(await service.request('GET', '/api/admin/../me')).toBeNull()
    expect(await service.request('GET', '//example.org/api/admin/state')).toBeNull()
    expect(await service.request('TRACE', '/api/admin/state')).toBeNull()
    expect((await service.request('GET', '/api/admin/history'))?.status).toBe(200)
  })

  it('refuses a wrong password with a sentence, and holds no session', async () => {
    const { service } = panel()
    const result = await service.signIn({
      server: server.url,
      name: ADMIN.name,
      password: 'pas le bon mot de passe',
      remember: true
    }) // sign-in 3
    expect(result).toEqual({ ok: false, reason: 'refused', message: 'Wrong name or password.' })
    expect((await service.getSnapshot()).link).toBe('signed-out')
    expect(await service.request('GET', '/api/admin/state')).toBeNull()
  })

  it('turns the MC’s account away and gives its session back', async () => {
    const made = await server.call('PUT', '/api/admin/mc', { token: elsewhere, body: MC })
    expect(made.status).toBe(200)

    const { service } = panel()
    const result = await service.signIn({ server: server.url, ...MC, remember: true }) // sign-in 4
    expect(result).toMatchObject({ ok: false, reason: 'not-admin' })
    expect((await service.getSnapshot()).link).toBe('signed-out')

    // Nothing of the MC is left open by this app: the service holds no session of hers.
    expect((await devices()).filter((device) => device.role === 'mc')).toEqual([])
  })

  it('signing out ends the session on the service too', async () => {
    const vault = createMemoryVault(true)
    const mine = panel(vault)
    await signIn(mine) // sign-in 5
    const token = vault.held!.token
    expect((await server.call('GET', '/api/me', { token })).status).toBe(200)

    await mine.service.signOut()

    expect(mine.last()).toMatchObject({ link: 'signed-out', account: null, state: null })
    expect(vault.held).toBeNull()
    expect((await server.call('GET', '/api/me', { token })).status).toBe(401)
  })

  it('a kept session signs the next run of the app in, without the password', async () => {
    const vault = createMemoryVault(true)
    const settingsPath = join(dir, 'kept.json')
    await signIn(panel(vault, settingsPath)) // sign-in 6
    expect(vault.held).not.toBeNull()

    const next = panel(vault, settingsPath)
    expect((await next.service.getSnapshot()).link).toBe('connecting')
    await until('the state, from the kept session', () => next.last()?.link === 'online')
    expect(next.last().account).toBe(ADMIN.name)
  })

  it('a kept session is never sent to another address than the one that gave it', async () => {
    const vault = createMemoryVault(true)
    vault.held = { server: 'https://somewhere.else.example', token: 'a-session-of-another-service' }
    const settingsPath = join(dir, 'kept.json') // its address is this test's service
    const next = panel(vault, settingsPath)
    expect((await next.service.getSnapshot()).link).toBe('signed-out')
  })

  it('without a keychain the session is not kept, and is not a remembered one', async () => {
    const rememberedBefore = (await devices()).filter((device) => device.remembered)
    const vault = createMemoryVault(false)
    const mine = panel(vault)
    expect(await signIn(mine, true)).toEqual({ ok: true }) // sign-in 7
    expect(mine.last()).toMatchObject({ link: 'online' })
    expect(mine.service.keychain()).toEqual({ canRemember: false, backend: 'none' })
    expect(vault.held).toBeNull()
    // "Stay signed in" was ticked, and this machine cannot protect a session: the app did
    // not ask the service for a 90-day one.
    expect((await devices()).filter((device) => device.remembered)).toEqual(rememberedBefore)
  })

  it('goes back to the form when the service ends the session', async () => {
    const vault = createMemoryVault(true)
    const mine = panel(vault)
    await signIn(mine) // sign-in 8
    const token = vault.held!.token

    // "Forget this device" on the admin page, or a password change.
    await server.call('DELETE', '/api/session', { token })
    await mine.service.refresh()

    expect(mine.last()).toMatchObject({ link: 'signed-out', notice: 'session-ended', state: null })
    expect(vault.held).toBeNull()
  })

  it('says unreachable when nothing answers at the address', async () => {
    const { service } = panel()
    // No request reaches the service: this is not one of the counted sign-ins.
    const result = await service.signIn({ server: 'http://localhost:9', ...ADMIN, remember: true })
    expect(result).toMatchObject({ ok: false, reason: 'unreachable' })
  })
})
