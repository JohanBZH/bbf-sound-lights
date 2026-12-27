import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { listVotes, parseVote, writeVote } from './voteStore'
import type { Vote } from '../shared/types/soundcheck'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'sampler-votes-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

function makeVote(id: string, createdAt: string): Vote {
  return {
    id,
    createdAt,
    scale: { bottomDbfs: -50, topDbfs: -10 },
    takes: [
      {
        maxDbfs: -21.5,
        durationMs: 4200,
        clipped: false,
        deviceKind: 'usb',
        deviceName: 'Nor-Tec',
        recordedAt: createdAt
      },
      null
    ]
  }
}

describe('voteStore', () => {
  it('returns an empty list when the directory does not exist yet', async () => {
    const dir = await makeTempDir()
    expect(await listVotes(join(dir, 'missing'))).toEqual([])
  })

  it('round-trips votes, newest first, and overwrites a vote written again', async () => {
    const dir = await makeTempDir()
    const older = makeVote('2026-10-19T20-00-00-000Z', '2026-10-19T20:00:00.000Z')
    const newer = makeVote('2026-10-19T21-00-00-000Z', '2026-10-19T21:00:00.000Z')

    await writeVote(dir, older)
    await writeVote(dir, newer)
    const updated = { ...older, takes: [older.takes[0], older.takes[0]] }
    await writeVote(dir, updated)

    expect(await listVotes(dir)).toEqual([newer, updated])
  })

  it('skips an unreadable file instead of failing the whole list', async () => {
    const dir = await makeTempDir()
    const vote = makeVote('ok', '2026-10-19T20:00:00.000Z')
    await writeVote(dir, vote)
    await fs.writeFile(join(dir, 'broken.json'), '{ not json', 'utf-8')

    expect(await listVotes(dir)).toEqual([vote])
  })

  it('refuses an id that could escape the votes directory', async () => {
    const dir = await makeTempDir()
    await expect(writeVote(dir, makeVote('../evil', '2026-10-19'))).rejects.toThrow(/invalid/)
  })
})

describe('voteStore file validation', () => {
  // Regression: a file holding valid JSON of the wrong shape ("null", "{}") passed the parse,
  // then made the sort throw, so one bad file hid the whole vote history at startup.
  it('skips files that are valid JSON but not a vote', async () => {
    const dir = await makeTempDir()
    const vote = makeVote('ok', '2026-10-19T20:00:00.000Z')
    await writeVote(dir, vote)
    await fs.writeFile(join(dir, 'null.json'), 'null', 'utf-8')
    await fs.writeFile(join(dir, 'empty-object.json'), '{}', 'utf-8')
    await fs.writeFile(join(dir, 'list.json'), '[1, 2]', 'utf-8')
    await fs.writeFile(
      join(dir, 'no-takes.json'),
      JSON.stringify({ id: 'no-takes', createdAt: '2026-10-19', scale: vote.scale }),
      'utf-8'
    )

    expect(await listVotes(dir)).toEqual([vote])
  })

  it('leaves no temporary file in the votes directory after a write', async () => {
    const dir = await makeTempDir()

    await writeVote(dir, makeVote('clean', '2026-10-19T20:00:00.000Z'))

    expect(await fs.readdir(dir)).toEqual(['clean.json'])
  })
})

describe('parseVote', () => {
  const valid = makeVote('v1', '2026-10-19T20:00:00.000Z')

  it('returns a well-formed vote unchanged, labels included', () => {
    expect(parseVote(valid)).toEqual(valid)
    expect(parseVote({ ...valid, labels: ['Blue', 'Red'] })).toEqual({
      ...valid,
      labels: ['Blue', 'Red']
    })
  })

  it('rejects a vote whose scale could not be used to rank anything', () => {
    expect(parseVote({ ...valid, scale: undefined })).toBeNull()
    expect(parseVote({ ...valid, scale: { bottomDbfs: -10, topDbfs: -50 } })).toBeNull()
    expect(parseVote({ ...valid, scale: { bottomDbfs: 'low', topDbfs: -10 } })).toBeNull()
  })

  it('rejects a vote with a take that has no measured level', () => {
    expect(parseVote({ ...valid, takes: [{ durationMs: 10 }] })).toBeNull()
    expect(parseVote({ ...valid, takes: ['loud'] })).toBeNull()
    expect(parseVote({ ...valid, takes: [] })).toBeNull()
  })

  it('repairs optional take fields instead of rejecting the vote', () => {
    const parsed = parseVote({ ...valid, takes: [{ maxDbfs: -12 }, null], labels: [1, 2] })

    expect(parsed?.takes).toEqual([
      {
        maxDbfs: -12,
        durationMs: 0,
        clipped: false,
        deviceKind: null,
        deviceName: null,
        recordedAt: ''
      },
      null
    ])
    expect(parsed?.labels).toBeUndefined()
  })

  it('rejects an id that could not have been written by this app', () => {
    expect(parseVote({ ...valid, id: '../evil' })).toBeNull()
    expect(parseVote({ ...valid, id: 7 })).toBeNull()
  })
})
