import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { readPreset, writePreset, listPresets, deletePreset, renamePreset } from './presetStore'
import type { Preset } from '../shared/types/preset'
import { ALL_PAD_IDS } from '../shared/types/padId'

const tempDirs: string[] = []

async function makeTempPresetsDir(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'sampler-presets-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

const samplePreset: Preset = {
  pads: Object.fromEntries(
    ALL_PAD_IDS.map((padId) => [
      padId,
      { filePath: null, sampleName: null, playbackMode: 'toggle-play-stop', gainTrim: 1 }
    ])
  ) as Preset['pads'],
  mixer: {
    channel1: { volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
    channel2: { volume: 1, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
    crossfader: 0.5
  }
}

describe('presetStore', () => {
  it('round-trips a preset through writePreset then readPreset', async () => {
    const dir = await makeTempPresetsDir()

    await writePreset(dir, 'my-set', samplePreset)
    const loaded = await readPreset(dir, 'my-set')

    expect(loaded).toEqual(samplePreset)
  })

  it('readPreset returns null for a name that was never written', async () => {
    const dir = await makeTempPresetsDir()

    const loaded = await readPreset(dir, 'does-not-exist')

    expect(loaded).toBeNull()
  })

  it('readPreset returns null when the presets directory does not exist yet', async () => {
    const loaded = await readPreset(join(tmpdir(), 'sampler-presets-never-created'), 'anything')

    expect(loaded).toBeNull()
  })

  it('listPresets returns an empty array when the directory does not exist yet', async () => {
    const names = await listPresets(join(tmpdir(), 'sampler-presets-never-created'))

    expect(names).toEqual([])
  })

  it('listPresets reflects what has been written, as names without the .json extension', async () => {
    const dir = await makeTempPresetsDir()
    await writePreset(dir, 'alpha', samplePreset)
    await writePreset(dir, 'beta', samplePreset)

    const names = await listPresets(dir)

    expect(names.sort()).toEqual(['alpha', 'beta'])
  })

  it('writePreset overwrites an existing preset with the same name', async () => {
    const dir = await makeTempPresetsDir()
    await writePreset(dir, 'my-set', samplePreset)

    const changed: Preset = {
      ...samplePreset,
      mixer: { ...samplePreset.mixer, crossfader: 0.1 }
    }
    await writePreset(dir, 'my-set', changed)

    const loaded = await readPreset(dir, 'my-set')
    expect(loaded?.mixer.crossfader).toBe(0.1)
  })

  it('deletePreset removes an existing preset so it no longer appears in listPresets', async () => {
    const dir = await makeTempPresetsDir()
    await writePreset(dir, 'alpha', samplePreset)
    await writePreset(dir, 'beta', samplePreset)

    await deletePreset(dir, 'alpha')

    expect(await listPresets(dir)).toEqual(['beta'])
    expect(await readPreset(dir, 'alpha')).toBeNull()
  })

  it('deletePreset does not throw for a name that was never written', async () => {
    const dir = await makeTempPresetsDir()

    await expect(deletePreset(dir, 'does-not-exist')).resolves.toBeUndefined()
  })

  it('deletePreset does not throw when the presets directory does not exist yet', async () => {
    await expect(
      deletePreset(join(tmpdir(), 'sampler-presets-never-created'), 'anything')
    ).resolves.toBeUndefined()
  })
})

describe('presetStore robustness', () => {
  // Regression: a preset saved before the extra pads existed (or edited by hand) used to be
  // returned as it was on disk, and applying it threw on the first pad it did not contain.
  it('readPreset completes an older file: missing pads and mixer get their defaults', async () => {
    const dir = await makeTempPresetsDir()
    await fs.writeFile(
      join(dir, 'old.json'),
      JSON.stringify({
        pads: {
          'deck1-loop-in': {
            filePath: '/s/thunder.wav',
            sampleName: 'Thunder',
            playbackMode: 'loop',
            gainTrim: 0.4
          }
        }
      }),
      'utf-8'
    )

    const loaded = await readPreset(dir, 'old')

    expect(Object.keys(loaded!.pads).sort()).toEqual([...ALL_PAD_IDS].sort())
    expect(loaded!.pads['deck1-loop-in'].sampleName).toBe('Thunder')
    expect(loaded!.pads['deck2-extra-1']).toEqual(samplePreset.pads['deck2-extra-1'])
    expect(loaded!.mixer).toEqual(samplePreset.mixer)
  })

  it('reports a damaged file by name instead of a JSON syntax error', async () => {
    const dir = await makeTempPresetsDir()
    await fs.writeFile(join(dir, 'cut.json'), '{"pads":{"deck1-lo', 'utf-8')

    await expect(readPreset(dir, 'cut')).rejects.toThrow(
      'The preset "cut" is damaged and cannot be read.'
    )
  })

  it('refuses a name that is not a valid file name, and writes nothing', async () => {
    const root = await makeTempPresetsDir()
    const dir = join(root, 'presets')

    await expect(writePreset(dir, 'intro/outro', samplePreset)).rejects.toThrow(/cannot contain/i)
    await expect(writePreset(dir, '../escaped', samplePreset)).rejects.toThrow(/cannot contain/i)
    await expect(readPreset(dir, '../escaped')).rejects.toThrow(/invalid/i)

    expect(await fs.readdir(root)).toEqual([])
  })

  it('renamePreset moves the preset and refuses to replace another one unless told to', async () => {
    const dir = await makeTempPresetsDir()
    const other: Preset = { ...samplePreset, mixer: { ...samplePreset.mixer, crossfader: 0.9 } }
    await writePreset(dir, 'mine', samplePreset)
    await writePreset(dir, 'other', other)

    await renamePreset(dir, 'mine', 'renamed')
    expect(await listPresets(dir)).toEqual(['other', 'renamed'])

    await expect(renamePreset(dir, 'renamed', 'other')).rejects.toThrow(
      'A preset named "other" already exists.'
    )
    expect((await readPreset(dir, 'other'))?.mixer.crossfader).toBe(0.9)

    await renamePreset(dir, 'renamed', 'other', true)
    expect(await listPresets(dir)).toEqual(['other'])
    expect((await readPreset(dir, 'other'))?.mixer.crossfader).toBe(0.5)
  })

  it('leaves no temporary file in the presets directory after a write', async () => {
    const dir = await makeTempPresetsDir()

    await writePreset(dir, 'clean', samplePreset)

    expect(await fs.readdir(dir)).toEqual(['clean.json'])
  })
})
