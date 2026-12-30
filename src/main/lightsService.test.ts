import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { LightsService, readLightsSettings, writeLightsSettings } from './lightsService'
import { startFakeWled, type FakeWled } from './test/fakeWled'
import { DEFAULT_LIGHTS_SETTINGS } from '../shared/types/lights'

const HEIGHT = DEFAULT_LIGHTS_SETTINGS.height

let dir: string
let file: string
let wled: FakeWled
let service: LightsService

const addressOf = (device: FakeWled): string => `${device.host}:${device.httpPort}`

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'bbf-lights-'))
  file = join(dir, 'lights-settings.json')
  wled = await startFakeWled()
  service = new LightsService(file)
})

afterEach(async () => {
  await wled.stop()
  await fs.rm(dir, { recursive: true, force: true })
})

describe('readLightsSettings / writeLightsSettings', () => {
  it('gives the defaults when no file exists, or when it is damaged', async () => {
    expect(await readLightsSettings(file)).toEqual(DEFAULT_LIGHTS_SETTINGS)
    await fs.writeFile(file, '{ "address": ')
    expect(await readLightsSettings(file)).toEqual(DEFAULT_LIGHTS_SETTINGS)
  })

  it('round-trips an address, in its plain form, and a height', async () => {
    const written = await writeLightsSettings(file, {
      address: 'http://192.168.77.10/',
      height: 512
    })
    expect(written).toEqual({ address: '192.168.77.10', height: 512 })
    expect(await readLightsSettings(file)).toEqual({ address: '192.168.77.10', height: 512 })
  })

  it('reads a file saved before the height existed', async () => {
    await fs.writeFile(file, JSON.stringify({ address: '192.168.77.10' }))
    expect(await readLightsSettings(file)).toEqual({ address: '192.168.77.10', height: HEIGHT })
  })

  it('writes no address when given something else', async () => {
    await writeLightsSettings(file, { address: '192.168.77.10' })
    expect(await writeLightsSettings(file, { address: 'wled.local' })).toEqual({
      address: '',
      height: HEIGHT
    })
    expect(await readLightsSettings(file)).toEqual({ address: '', height: HEIGHT })
  })
})

describe('LightsService', () => {
  it('has no status until an address is entered', async () => {
    expect(await service.getSettings()).toEqual(DEFAULT_LIGHTS_SETTINGS)
    expect(await service.status()).toBeNull()
    expect(wled.requests).toEqual([])
  })

  it('asks the device at the saved address', async () => {
    await service.setSettings({ address: addressOf(wled) })
    expect(await service.status()).toEqual({
      reachable: true,
      device: { version: '16.1.0', name: 'Fake', signal: 80 }
    })
  })

  it('sends one question for two asked at the same moment', async () => {
    await service.setSettings({ address: addressOf(wled) })
    const [first, second] = await Promise.all([service.status(), service.status()])
    expect(first?.reachable).toBe(true)
    expect(second).toEqual(first)
    expect(wled.requests).toHaveLength(1)
    // Each later question is a new one: the answer is not kept.
    await service.status()
    expect(wled.requests).toHaveLength(2)
  })

  it('reads the address saved by an earlier run', async () => {
    await writeLightsSettings(file, { address: addressOf(wled) })
    expect((await service.status())?.reachable).toBe(true)
  })

  it('follows a change of address', async () => {
    const other = await startFakeWled()
    other.info = { ...other.info, name: 'Other' }
    try {
      await service.setSettings({ address: addressOf(wled) })
      await service.status()
      await service.setSettings({ address: addressOf(other) })
      const status = await service.status()
      expect(status?.reachable && status.device.name).toBe('Other')
      expect(wled.requests).toHaveLength(1)
    } finally {
      await other.stop()
    }
  })

  it('says unreachable, with the reason, when the device is off', async () => {
    await service.setSettings({ address: addressOf(wled) })
    await wled.stop()
    expect(await service.status()).toEqual({
      reachable: false,
      error: 'no connection (ECONNREFUSED)'
    })
    wled = await startFakeWled()
  })

  it('changes the height without touching the address, and the other way round', async () => {
    await service.setSettings({ address: '192.168.77.10' })
    expect(await service.setSettings({ height: 512 })).toEqual({
      address: '192.168.77.10',
      height: 512
    })
    expect(await service.setSettings({ address: '192.168.77.20' })).toEqual({
      address: '192.168.77.20',
      height: 512
    })
    expect(await readLightsSettings(file)).toEqual({ address: '192.168.77.20', height: 512 })
  })

  it('keeps both of two changes asked at the same moment', async () => {
    await Promise.all([
      service.setSettings({ address: '192.168.77.10' }),
      service.setSettings({ height: 640 })
    ])
    expect(await service.getSettings()).toEqual({ address: '192.168.77.10', height: 640 })
    expect(await readLightsSettings(file)).toEqual({ address: '192.168.77.10', height: 640 })
  })

  it('keeps what an earlier run saved when one field changes', async () => {
    await writeLightsSettings(file, { address: '192.168.77.10', height: 700 })
    await service.setSettings({ address: '192.168.77.30' })
    expect(await new LightsService(file).getSettings()).toEqual({
      address: '192.168.77.30',
      height: 700
    })
  })

  it('changes nothing when given something that is not a set of changes', async () => {
    await service.setSettings({ address: '192.168.77.10', height: 512 })
    for (const junk of [null, undefined, 'tall', 42]) {
      expect(await service.setSettings(junk)).toEqual({ address: '192.168.77.10', height: 512 })
    }
  })

  it('goes back to no status when the address is cleared', async () => {
    await service.setSettings({ address: addressOf(wled) })
    await service.status()
    await service.setSettings({ address: '' })
    expect(await service.status()).toBeNull()
  })
})
