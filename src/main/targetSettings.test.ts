import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { readTargetSettings, writeTargetSettings } from './targetSettings'
import { DEFAULT_TARGET_SETTINGS } from '../shared/types/target'

const tempDirs: string[] = []

async function tempFile(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'bbf-target-'))
  tempDirs.push(dir)
  return join(dir, 'target-settings.json')
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('readTargetSettings / writeTargetSettings', () => {
  it('gives the defaults when no file exists', async () => {
    expect(await readTargetSettings(await tempFile())).toEqual(DEFAULT_TARGET_SETTINGS)
  })

  it('round-trips saved settings', async () => {
    const file = await tempFile()
    const settings = {
      centre: 72,
      width: 10,
      practiceSeconds: 20,
      recordingSeconds: 8,
      passPercent: 80
    }
    expect(await writeTargetSettings(file, settings)).toEqual(settings)
    expect(await readTargetSettings(file)).toEqual(settings)
  })

  it('writes valid settings even when given invalid ones, and says what it wrote', async () => {
    const file = await tempFile()
    const written = await writeTargetSettings(file, { centre: 500, width: 'x' })
    expect(written).toEqual({ ...DEFAULT_TARGET_SETTINGS, centre: 100 })
    expect(JSON.parse(await fs.readFile(file, 'utf-8'))).toEqual(written)
  })

  it('gives the defaults for a damaged file', async () => {
    const file = await tempFile()
    await fs.writeFile(file, '{ not json')
    expect(await readTargetSettings(file)).toEqual(DEFAULT_TARGET_SETTINGS)
  })
})
