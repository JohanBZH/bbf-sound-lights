import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WledDriver } from './wledDriver'
import { startFakeWled, type FakeWled } from './test/fakeWled'

let wled: FakeWled
let driver: WledDriver

function makeDriver(overrides: { requestTimeoutMs?: number; holdSeconds?: number } = {}): void {
  driver = new WledDriver({
    host: wled.host,
    httpPort: wled.httpPort,
    udpPort: wled.udpPort,
    ...overrides
  })
}

beforeEach(async () => {
  wled = await startFakeWled()
  makeDriver()
})

afterEach(async () => {
  await driver.close()
  await wled.stop()
})

describe('show', () => {
  it('sends one DRGB datagram with a colour per fixture', async () => {
    driver.show([
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 255]
    ])
    const datagram = await wled.nextDatagram()
    expect([...datagram]).toEqual([2, 2, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255])
  })

  it('tells WLED how long to hold the frame', async () => {
    await driver.close()
    makeDriver({ holdSeconds: 5 })
    driver.show([[1, 2, 3]])
    expect((await wled.nextDatagram())[1]).toBe(5)
  })

  it('keeps the order of frames sent in a row', async () => {
    driver.show([[1, 0, 0]])
    driver.show([[2, 0, 0]])
    driver.show([[3, 0, 0]])
    const reds = [
      (await wled.nextDatagram())[2],
      (await wled.nextDatagram())[2],
      (await wled.nextDatagram())[2]
    ]
    // Holds on localhost. On a real network UDP promises neither order nor delivery.
    expect(reds).toEqual([1, 2, 3])
  })

  it('does nothing once closed, and does not throw', async () => {
    await driver.close()
    expect(() => driver.show([[255, 255, 255]])).not.toThrow()
  })

  it('does not throw when nothing listens', async () => {
    await wled.stop()
    expect(() => driver.show([[255, 255, 255]])).not.toThrow()
    wled = await startFakeWled()
  })
})

describe('status', () => {
  it('reads what the device says about itself', async () => {
    wled.info = {
      ver: '16.1.0',
      name: 'Scène',
      leds: { count: 4 },
      live: true,
      wifi: { signal: 64 }
    }
    expect(await driver.status()).toEqual({
      reachable: true,
      device: { version: '16.1.0', name: 'Scène', ledCount: 4, signal: 64, live: true }
    })
    expect(wled.requests).toEqual([{ method: 'GET', path: '/json/info', body: undefined }])
  })

  it('says unreachable when nothing listens at the address', async () => {
    await wled.stop()
    const status = await driver.status()
    expect(status).toEqual({ reachable: false, error: 'no connection (ECONNREFUSED)' })
    wled = await startFakeWled()
  })

  it('gives up on a device that does not answer in time', async () => {
    await driver.close()
    makeDriver({ requestTimeoutMs: 80 })
    wled.behaviour = 'silent'
    const started = Date.now()
    expect(await driver.status()).toEqual({
      reachable: false,
      error: 'no answer within 80 ms'
    })
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('says unreachable when another kind of device answers', async () => {
    wled.behaviour = 'stranger'
    expect(await driver.status()).toEqual({
      reachable: false,
      error: '127.0.0.1 answers, but not as WLED'
    })
  })

  it('says unreachable on an HTTP error', async () => {
    wled.behaviour = 'broken'
    expect(await driver.status()).toEqual({ reachable: false, error: 'HTTP 500' })
  })

  it('answers again once the device is back', async () => {
    await driver.close()
    makeDriver({ requestTimeoutMs: 80 })
    wled.behaviour = 'silent'
    expect((await driver.status()).reachable).toBe(false)
    wled.behaviour = 'wled'
    expect((await driver.status()).reachable).toBe(true)
  })
})

describe('setState', () => {
  it('posts only the fields to change', async () => {
    await driver.setState({ on: true, bri: 64 })
    expect(wled.requests).toEqual([
      { method: 'POST', path: '/json/state', body: { on: true, bri: 64 } }
    ])
  })

  it('rejects with a short reason when the device is gone', async () => {
    await wled.stop()
    await expect(driver.setState({ on: false })).rejects.toThrow('no connection (ECONNREFUSED)')
    wled = await startFakeWled()
  })

  it('rejects when the device does not confirm', async () => {
    wled.behaviour = 'refusing'
    await expect(driver.setState({ bri: 10 })).rejects.toThrow('did not accept the change')
  })
})

describe('requests', () => {
  it('go out one at a time, in the order they were asked', async () => {
    await Promise.all([
      driver.setState({ bri: 1 }),
      driver.status(),
      driver.setState({ bri: 2 }),
      driver.setState({ bri: 3 })
    ])
    expect(wled.mostRequestsAtOnce).toBe(1)
    expect(wled.requests.map((request) => request.body)).toEqual([
      { bri: 1 },
      undefined,
      { bri: 2 },
      { bri: 3 }
    ])
  })

  it('are not held up by one that failed', async () => {
    await driver.close()
    makeDriver({ requestTimeoutMs: 80 })
    wled.behaviour = 'silent'
    const lost = driver.setState({ bri: 1 })
    // Asked while the first is still waiting for its answer, so it sits in the queue.
    const queued = driver.setState({ bri: 2 })
    await expect(lost).rejects.toThrow('no answer within 80 ms')
    wled.behaviour = 'wled'
    await expect(queued).resolves.toBeUndefined()
  })

  it('are refused once closed', async () => {
    await driver.close()
    expect((await driver.status()).reachable).toBe(false)
    await expect(driver.setState({ on: true })).rejects.toThrow('closed')
    expect(wled.requests).toEqual([])
  })
})
