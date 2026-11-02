import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { normalizeSettings, readSettings, writeSettings } from './soundcheckSettings'
import { DEFAULT_SOUNDCHECK_SETTINGS } from '../shared/types/soundcheck'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('normalizeSettings', () => {
  it('falls back to the defaults for missing or invalid input', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SOUNDCHECK_SETTINGS)
    expect(normalizeSettings({ device: 'bluetooth' }).device).toBe('usb')
  })

  it('rejects a scale whose top is not above its bottom', () => {
    const settings = normalizeSettings({
      device: 'internal',
      scale: { bottomDbfs: -10, topDbfs: -20 }
    })
    expect(settings).toEqual({ device: 'internal', scale: DEFAULT_SOUNDCHECK_SETTINGS.scale })
  })
})

describe('readSettings / writeSettings', () => {
  it('returns the defaults when no file exists, and round-trips a saved file', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'sampler-soundcheck-test-'))
    tempDirs.push(dir)
    const file = join(dir, 'nested', 'soundcheck.json')

    expect(await readSettings(file)).toEqual(DEFAULT_SOUNDCHECK_SETTINGS)

    const saved = { device: 'internal' as const, scale: { bottomDbfs: -60, topDbfs: -5 } }
    await writeSettings(file, saved)
    expect(await readSettings(file)).toEqual(saved)
  })
})
