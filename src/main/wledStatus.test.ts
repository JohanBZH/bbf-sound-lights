import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { askWled } from './wledStatus'
import { startFakeWled, type FakeWled } from './test/fakeWled'

let wled: FakeWled

const ask = (timeoutMs?: number): ReturnType<typeof askWled> =>
  askWled({ host: wled.host, port: wled.httpPort }, timeoutMs)

beforeEach(async () => {
  wled = await startFakeWled()
})

afterEach(async () => {
  await wled.stop()
})

describe('askWled', () => {
  it('reads what the device says about itself', async () => {
    wled.info = { ver: '16.1.0', name: 'Scène', leds: { count: 4 }, wifi: { signal: 64 } }
    expect(await ask()).toEqual({
      reachable: true,
      device: { version: '16.1.0', name: 'Scène', signal: 64 }
    })
    expect(wled.requests).toEqual([{ method: 'GET', path: '/json/info' }])
  })

  it('says unreachable when nothing listens at the address', async () => {
    await wled.stop()
    expect(await ask()).toEqual({ reachable: false, error: 'no connection (ECONNREFUSED)' })
    wled = await startFakeWled()
  })

  it('gives up on a device that does not answer in time', async () => {
    wled.behaviour = 'silent'
    const started = Date.now()
    expect(await ask(80)).toEqual({ reachable: false, error: 'no answer within 80 ms' })
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('says unreachable when another kind of device answers', async () => {
    wled.behaviour = 'stranger'
    expect(await ask()).toEqual({
      reachable: false,
      error: '127.0.0.1 answers, but not as WLED'
    })
  })

  it('says unreachable on an HTTP error', async () => {
    wled.behaviour = 'broken'
    expect(await ask()).toEqual({ reachable: false, error: 'HTTP 500' })
  })

  it('answers again once the device is back', async () => {
    wled.behaviour = 'silent'
    expect((await ask(80)).reachable).toBe(false)
    wled.behaviour = 'wled'
    expect((await ask(80)).reachable).toBe(true)
  })
})
