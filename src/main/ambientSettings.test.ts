import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { readAmbientSettings, writeAmbientSettings } from './ambientSettings'
import { DEFAULT_AMBIENT_SETTINGS } from '../shared/types/ambient'

const tempDirs: string[] = []

async function tempFile(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'bbf-ambient-'))
  tempDirs.push(dir)
  return join(dir, 'ambient-settings.json')
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('readAmbientSettings / writeAmbientSettings', () => {
  it('gives the defaults when no file exists', async () => {
    expect(await readAmbientSettings(await tempFile())).toEqual(DEFAULT_AMBIENT_SETTINGS)
  })

  it('round-trips saved settings', async () => {
    const file = await tempFile()
    const settings = {
      items: [{ id: 'a', path: '/shows/taverne.png' }],
      selectedId: 'a',
      fit: 'contain' as const
    }
    expect(await writeAmbientSettings(file, settings)).toEqual(settings)
    expect(await readAmbientSettings(file)).toEqual(settings)
  })

  it('writes valid settings even when given invalid ones, and says what it wrote', async () => {
    const file = await tempFile()
    const written = await writeAmbientSettings(file, {
      items: [{ id: 'a', path: '/etc/passwd' }],
      selectedId: 'a',
      fit: 'stretch'
    })
    expect(written).toEqual(DEFAULT_AMBIENT_SETTINGS)
    expect(JSON.parse(await fs.readFile(file, 'utf-8'))).toEqual(written)
  })

  it('gives the defaults for a damaged file', async () => {
    const file = await tempFile()
    await fs.writeFile(file, '{ not json')
    expect(await readAmbientSettings(file)).toEqual(DEFAULT_AMBIENT_SETTINGS)
  })
})
