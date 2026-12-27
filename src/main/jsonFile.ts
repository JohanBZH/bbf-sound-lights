import { promises as fs } from 'fs'
import { dirname } from 'path'

// Everything the app persists is a small JSON file under userData. This module is the one
// place that decides HOW such a file is written, so every store gets the same guarantees:
//
// 1. Atomic replace. The new content goes to a temporary file in the same directory, is
//    flushed to disk, and is then renamed over the target. rename() within one filesystem is
//    atomic: any reader, and any crash or quit, sees either the complete old file or the
//    complete new one. Writing in place instead truncates the file first, so an interruption
//    leaves it empty or cut short and the previous content is already gone.
//
// 2. One operation at a time per file. Two writes to the same path started together would
//    otherwise interleave (both truncate, then both write from offset 0), and the result is
//    the shorter content followed by the tail of the longer one. Queuing per path also makes
//    read-modify-write updates safe: nothing else touches the file between the read and the
//    write.
//
// 3. The app can wait for it. fileWorkSettled() lets the quit sequence hold on until writes
//    that were requested while the window was closing have reached the disk.

export class CorruptFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CorruptFileError'
  }
}

const tails = new Map<string, Promise<void>>()
const inFlight = new Set<Promise<void>>()

/** Runs `task` once every earlier task on the same file has finished, whatever its outcome. */
export function serialized<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(filePath) ?? Promise.resolve()
  const run = previous.then(task)
  const tail = run.then(
    () => undefined,
    () => undefined
  )
  tails.set(filePath, tail)
  inFlight.add(tail)
  void tail.then(() => {
    inFlight.delete(tail)
    if (tails.get(filePath) === tail) tails.delete(filePath)
  })
  return run
}

/**
 * Same as `serialized`, for an operation that spans several files (a rename). Locks are taken
 * in sorted order: two operations that need the same pair can then never each hold one and
 * wait for the other.
 */
export function serializedAll<T>(filePaths: string[], task: () => Promise<T>): Promise<T> {
  const ordered = [...new Set(filePaths)].sort()
  return ordered.reduceRight<() => Promise<T>>(
    (inner, filePath) => () => serialized(filePath, inner),
    task
  )()
}

export function hasPendingFileWork(): boolean {
  return inFlight.size > 0
}

/** Resolves once no file operation is running or queued, including ones queued meanwhile. */
export async function fileWorkSettled(): Promise<void> {
  while (inFlight.size > 0) {
    await Promise.all([...inFlight])
  }
}

let tempCounter = 0

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(dirname(filePath), { recursive: true })
  // Same directory as the target: rename() is only atomic within one filesystem. The name
  // does not end in .json, so a leftover from a crash is never listed as a preset or playlist.
  const tempPath = `${filePath}.${process.pid}-${tempCounter++}.tmp`
  try {
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2), {
      encoding: 'utf-8',
      // fsync before the rename: otherwise a power cut can leave the new name pointing at
      // data that never left the page cache.
      flush: true
    })
    await fs.rename(tempPath, filePath)
  } catch (error) {
    await fs.rm(tempPath, { force: true })
    throw error
  }
}

// "No such file" is its own answer, not a value: a file whose whole content is `null` is valid
// JSON that parses to null, and it must be reported as damaged, not as absent.
export type JsonFileContent = { exists: false } | { exists: true; value: unknown }

/**
 * The parsed content of a JSON file. `what` names the file for the user ('The playlist
 * "Saturday"') in the error raised when it exists but cannot be parsed.
 */
export async function readJson(filePath: string, what: string): Promise<JsonFileContent> {
  let text: string
  try {
    text = await fs.readFile(filePath, 'utf-8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { exists: false }
    }
    throw error
  }
  try {
    return { exists: true, value: JSON.parse(text) as unknown }
  } catch {
    throw new CorruptFileError(`${what} is damaged and cannot be read.`)
  }
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}
