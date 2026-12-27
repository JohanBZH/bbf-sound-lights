import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { findMissingFiles, readTrackDurations } from './trackMetadata'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'sampler-metadata-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

// Minimal 16-bit mono PCM WAV of silence: duration = sampleCount / sampleRate.
function silentWav(sampleRate: number, seconds: number): Buffer {
  const dataSize = sampleRate * seconds * 2
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + dataSize, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28) // byte rate
  header.writeUInt16LE(2, 32) // block align
  header.writeUInt16LE(16, 34) // bits per sample
  header.write('data', 36)
  header.writeUInt32LE(dataSize, 40)
  return Buffer.concat([header, Buffer.alloc(dataSize)])
}

describe('readTrackDurations', () => {
  it('reads the duration of each file from its headers', async () => {
    const dir = await makeTempDir()
    const oneSecond = join(dir, 'one.wav')
    const threeSeconds = join(dir, 'three.wav')
    await fs.writeFile(oneSecond, silentWav(8000, 1))
    await fs.writeFile(threeSeconds, silentWav(8000, 3))

    const durations = await readTrackDurations([oneSecond, threeSeconds])

    expect(durations[oneSecond]).toBeCloseTo(1)
    expect(durations[threeSeconds]).toBeCloseTo(3)
  })

  it('omits missing or unparseable files without failing the others', async () => {
    const dir = await makeTempDir()
    const good = join(dir, 'good.wav')
    const garbage = join(dir, 'garbage.mp3')
    await fs.writeFile(good, silentWav(8000, 2))
    await fs.writeFile(garbage, Buffer.from('not audio at all'))

    const durations = await readTrackDurations([good, garbage, join(dir, 'missing.flac')])

    expect(Object.keys(durations)).toEqual([good])
    expect(durations[good]).toBeCloseTo(2)
  })
})

describe('findMissingFiles', () => {
  it('returns the paths that cannot be read, in the order they were given', async () => {
    const dir = await makeTempDir()
    const present = join(dir, 'here.wav')
    await fs.writeFile(present, silentWav(8000, 1))

    const missing = await findMissingFiles([
      join(dir, 'gone-1.mp3'),
      present,
      join(dir, 'no-such-folder', 'gone-2.mp3')
    ])

    expect(missing).toEqual([join(dir, 'gone-1.mp3'), join(dir, 'no-such-folder', 'gone-2.mp3')])
  })

  it('returns nothing for an empty list or when every file is there', async () => {
    const dir = await makeTempDir()
    const present = join(dir, 'here.wav')
    await fs.writeFile(present, silentWav(8000, 1))

    expect(await findMissingFiles([])).toEqual([])
    expect(await findMissingFiles([present])).toEqual([])
  })
})
