import { promises as fs } from 'fs'
import { join } from 'path'
import type { Vote } from '../shared/types/soundcheck'

// Same pattern as presetStore.ts (AD-6): one JSON file per vote under userData/votes/, written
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
  await fs.mkdir(votesDir, { recursive: true })
  await fs.writeFile(voteFilePath(votesDir, vote.id), JSON.stringify(vote, null, 2), 'utf-8')
}

/** Every saved vote, newest first. Unreadable files are skipped rather than failing the list. */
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
      votes.push(JSON.parse(await fs.readFile(join(votesDir, name), 'utf-8')) as Vote)
    } catch {
      // A half-written or hand-edited file must not hide every other vote.
    }
  }
  return votes.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
