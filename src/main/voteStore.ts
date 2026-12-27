import { promises as fs } from 'fs'
import { join } from 'path'
import type { ScaleRange, Vote, VoteTake } from '../shared/types/soundcheck'
import { serialized, writeJsonAtomic } from './jsonFile'

// Same pattern as the presets (AD-6): one JSON file per vote under userData/votes/, written
// only by the main process, directory-parameterized so it is unit-testable against a temp dir.

const SAFE_ID = /^[\w-]+$/

function voteFilePath(votesDir: string, id: string): string {
  // The id becomes a file name: refuse anything that could escape the directory.
  if (!SAFE_ID.test(id)) {
    throw new Error(`invalid vote id: ${id}`)
  }
  return join(votesDir, `${id}.json`)
}

export async function writeVote(votesDir: string, vote: Vote): Promise<void> {
  const path = voteFilePath(votesDir, vote.id)
  // Atomic, so the crash this file exists to survive (FR24) cannot itself cut the file short.
  await serialized(path, () => writeJsonAtomic(path, vote))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseScale(raw: unknown): ScaleRange | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.bottomDbfs) || !isFiniteNumber(raw.topDbfs)) {
    return null
  }
  return raw.topDbfs > raw.bottomDbfs ? { bottomDbfs: raw.bottomDbfs, topDbfs: raw.topDbfs } : null
}

// undefined = not a take at all (the whole vote is rejected); null = an empty slot.
function parseTake(raw: unknown): VoteTake | null | undefined {
  if (raw === null) return null
  if (!isRecord(raw) || !isFiniteNumber(raw.maxDbfs)) return undefined
  return {
    maxDbfs: raw.maxDbfs,
    durationMs: isFiniteNumber(raw.durationMs) ? raw.durationMs : 0,
    clipped: raw.clipped === true,
    deviceKind: raw.deviceKind === 'usb' || raw.deviceKind === 'internal' ? raw.deviceKind : null,
    deviceName: typeof raw.deviceName === 'string' ? raw.deviceName : null,
    recordedAt: typeof raw.recordedAt === 'string' ? raw.recordedAt : ''
  }
}

/**
 * A vote the rest of the app can use without checking anything, or null. Parsing as JSON is
 * not enough: `null` or `{}` are valid JSON, and ranking, sorting and resuming all read
 * fields (createdAt, takes, scale) that such a file does not have.
 */
export function parseVote(raw: unknown): Vote | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) return null
  if (typeof raw.createdAt !== 'string' || !Array.isArray(raw.takes) || raw.takes.length === 0) {
    return null
  }
  const scale = parseScale(raw.scale)
  if (!scale) return null

  const takes: (VoteTake | null)[] = []
  for (const rawTake of raw.takes) {
    const take = parseTake(rawTake)
    if (take === undefined) return null
    takes.push(take)
  }

  const vote: Vote = { id: raw.id, createdAt: raw.createdAt, scale, takes }
  if (Array.isArray(raw.labels) && raw.labels.every((label) => typeof label === 'string')) {
    vote.labels = raw.labels as string[]
  }
  return vote
}

/** Every saved vote, newest first. Unusable files are skipped rather than failing the list. */
export async function listVotes(votesDir: string): Promise<Vote[]> {
  let names: string[]
  try {
    const entries = await fs.readdir(votesDir, { withFileTypes: true })
    names = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }

  const votes: Vote[] = []
  for (const name of names) {
    try {
      const vote = parseVote(JSON.parse(await fs.readFile(join(votesDir, name), 'utf-8')))
      if (vote) votes.push(vote)
    } catch {
      // A half-written or hand-edited file must not hide every other vote.
    }
  }
  return votes.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
