import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { listVotes, writeVote } from './voteStore'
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
