import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  CorruptFileError,
  fileWorkSettled,
  hasPendingFileWork,
  readJson,
  serialized,
  serializedAll,
  writeJsonAtomic
} from './jsonFile'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'bbf-jsonfile-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('writeJsonAtomic', () => {
  it('creates missing directories and writes readable JSON', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'nested', 'deep', 'file.json')

    await writeJsonAtomic(path, { a: 1 })

    expect(await readJson(path, 'The file')).toEqual({ exists: true, value: { a: 1 } })
  })

  it('leaves no temporary file behind', async () => {
    const dir = await makeTempDir()

    await writeJsonAtomic(join(dir, 'file.json'), { a: 1 })

    expect(await fs.readdir(dir)).toEqual(['file.json'])
  })

  it('keeps the previous content and cleans up when the write fails', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'file.json')
    await writeJsonAtomic(path, { kept: true })
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic // JSON.stringify throws on this

    await expect(writeJsonAtomic(path, cyclic)).rejects.toThrow()

    expect(await readJson(path, 'The file')).toEqual({ exists: true, value: { kept: true } })
    expect(await fs.readdir(dir)).toEqual(['file.json'])
  })
})

describe('readJson', () => {
  it('reports a file that does not exist as absent', async () => {
    const dir = await makeTempDir()
    expect(await readJson(join(dir, 'nope.json'), 'The file')).toEqual({ exists: false })
  })

  it('does not confuse a file containing the JSON value null with an absent file', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'null.json')
    await fs.writeFile(path, 'null', 'utf-8')

    expect(await readJson(path, 'The file')).toEqual({ exists: true, value: null })
  })

  it('names the file in the error when the content is not JSON', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'cut.json')
    await fs.writeFile(path, '{"tracks":[{"filePa', 'utf-8')

    const failure = readJson(path, 'The playlist "Saturday"')

    await expect(failure).rejects.toBeInstanceOf(CorruptFileError)
    await expect(failure).rejects.toThrow('The playlist "Saturday" is damaged and cannot be read.')
  })

  it('treats an empty file (a write cut short) as damaged, not as missing', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'empty.json')
    await fs.writeFile(path, '', 'utf-8')

    await expect(readJson(path, 'The file')).rejects.toBeInstanceOf(CorruptFileError)
  })
})

describe('serialized', () => {
  it('runs tasks on the same file one after the other, in the order they were queued', async () => {
    const events: string[] = []
    const slow = serialized('/same', async () => {
      events.push('slow start')
      await new Promise((resolve) => setTimeout(resolve, 20))
      events.push('slow end')
    })
    const fast = serialized('/same', async () => {
      events.push('fast')
    })

    await Promise.all([slow, fast])

    expect(events).toEqual(['slow start', 'slow end', 'fast'])
  })

  it('does not make different files wait for each other', async () => {
    const events: string[] = []
    const slow = serialized('/a', async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      events.push('a')
    })
    const fast = serialized('/b', async () => {
      events.push('b')
    })

    await Promise.all([slow, fast])

    expect(events).toEqual(['b', 'a'])
  })

  it('a failed task rejects for its caller without blocking the next one', async () => {
    const failing = serialized('/same', () => Promise.reject(new Error('boom')))
    const next = serialized('/same', () => Promise.resolve('ran'))

    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('ran')
  })

  // Regression: two decks holding the same playlist used to flush it at the same moment when
  // the app closed. Unqueued, the two writes interleaved and 44 runs out of 50 left a file
  // that was the short content followed by the tail of the long one.
  it('two concurrent writes of different lengths to one file leave valid JSON, last one wins', async () => {
    const dir = await makeTempDir()
    const path = join(dir, 'playlist.json')
    const long = { tracks: Array.from({ length: 200 }, (_, i) => ({ filePath: `/m/${i}.mp3` })) }
    const short = { tracks: [{ filePath: '/m/only.mp3' }] }

    for (let round = 0; round < 25; round++) {
      await Promise.all([
        serialized(path, () => writeJsonAtomic(path, long)),
        serialized(path, () => writeJsonAtomic(path, short))
      ])
      expect(await readJson(path, 'The file')).toEqual({ exists: true, value: short })
    }
  })
})

describe('serializedAll', () => {
  it('holds every file for the duration of the task', async () => {
    const events: string[] = []
    let started!: () => void
    const hasStarted = new Promise<void>((resolve) => (started = resolve))
    const both = serializedAll(['/x', '/y'], async () => {
      events.push('both start')
      started()
      await new Promise((resolve) => setTimeout(resolve, 20))
      events.push('both end')
    })
    // Queued while the two-file task is running: each must wait for it to finish.
    await hasStarted
    const onlyX = serialized('/x', async () => {
      events.push('x')
    })
    const onlyY = serialized('/y', async () => {
      events.push('y')
    })

    await Promise.all([both, onlyX, onlyY])

    expect(events.slice(0, 2)).toEqual(['both start', 'both end'])
    expect(events.slice(2).sort()).toEqual(['x', 'y'])
  })

  it('two operations needing the same pair in opposite order both complete (no deadlock)', async () => {
    const results = await Promise.all([
      serializedAll(['/p', '/q'], () => Promise.resolve('first')),
      serializedAll(['/q', '/p'], () => Promise.resolve('second'))
    ])

    expect(results).toEqual(['first', 'second'])
  })
})

describe('fileWorkSettled', () => {
  it('resolves only after queued work, including work queued while it waits', async () => {
    const done: string[] = []
    void serialized('/w', async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
      done.push('first')
      void serialized('/w', async () => {
        await new Promise((resolve) => setTimeout(resolve, 15))
        done.push('queued later')
      })
    })
    expect(hasPendingFileWork()).toBe(true)

    await fileWorkSettled()

    expect(done).toEqual(['first', 'queued later'])
    expect(hasPendingFileWork()).toBe(false)
  })
})
