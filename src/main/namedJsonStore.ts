import { promises as fs } from 'fs'
import { join } from 'path'
import { entryNameError, isSafeFileStem } from '../shared/entryName'
import {
  CorruptFileError,
  fileExists,
  readJson,
  serialized,
  serializedAll,
  writeJsonAtomic
} from './jsonFile'

// AD-6: presets and playlists are both "a directory of <name>.json files, read and written
// only by the main process". This is that pattern once, so both get identical name checking,
// atomic writes, per-file ordering and validation of what comes back from disk.
//
// Every function takes the directory as a parameter (not app.getPath) so the stores are
// unit-testable against a temp directory without a running Electron app.

export interface NamedJsonStore<T> {
  write(dir: string, name: string, value: T): Promise<void>
  /** The stored value, or null when nothing is saved under that name. */
  read(dir: string, name: string): Promise<T | null>
  remove(dir: string, name: string): Promise<void>
  list(dir: string): Promise<string[]>
  /** Fails if `to` is taken, unless `overwrite` is set. */
  rename(dir: string, from: string, to: string, overwrite?: boolean): Promise<void>
  /**
   * Read-modify-write under the file's lock. `change` returns the new value, or null to leave
   * the file alone. A name that is not saved is left alone too: an update never creates a file,
   * so a late patch cannot bring back something the user deleted.
   */
  update(dir: string, name: string, change: (current: T) => T | null): Promise<void>
}

interface StoreOptions<T> {
  /** Singular noun for messages: "preset", "playlist". */
  kind: string
  /**
   * Validates and completes parsed content. `migrated` asks for the result to be written back
   * (an old file gained fields). Throws when the content is not this kind of file at all.
   */
  normalize(raw: unknown): { value: T; migrated: boolean }
}

export function createNamedJsonStore<T>({ kind, normalize }: StoreOptions<T>): NamedJsonStore<T> {
  const describe = (name: string): string => `The ${kind} "${name}"`

  function filePath(dir: string, name: string): string {
    // The name becomes a file name: refuse anything that could leave the directory.
    if (!isSafeFileStem(name)) {
      throw new Error(`Invalid ${kind} name: ${name}`)
    }
    return join(dir, `${name}.json`)
  }

  function newFilePath(dir: string, name: string): string {
    const problem = entryNameError(name)
    if (problem) {
      throw new Error(problem)
    }
    return filePath(dir, name)
  }

  async function load(path: string, name: string): Promise<{ value: T; migrated: boolean } | null> {
    const file = await readJson(path, describe(name))
    if (!file.exists) return null
    try {
      return normalize(file.value)
    } catch {
      throw new CorruptFileError(`${describe(name)} is damaged and cannot be read.`)
    }
  }

  return {
    async write(dir, name, value) {
      const path = newFilePath(dir, name)
      const { value: clean } = normalize(value)
      await serialized(path, () => writeJsonAtomic(path, clean))
    },

    async read(dir, name) {
      const path = filePath(dir, name)
      return serialized(path, async () => {
        const loaded = await load(path, name)
        if (!loaded) return null
        if (loaded.migrated) {
          await writeJsonAtomic(path, loaded.value)
        }
        return loaded.value
      })
    },

    async remove(dir, name) {
      const path = filePath(dir, name)
      await serialized(path, () => fs.rm(path, { force: true }))
    },

    async list(dir) {
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true })
        return entries
          .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
          .map((entry) => entry.name.slice(0, -'.json'.length))
          .sort((a, b) => a.localeCompare(b))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return []
        }
        throw error
      }
    },

    async rename(dir, from, to, overwrite = false) {
      const fromPath = filePath(dir, from)
      const toPath = newFilePath(dir, to)
      if (fromPath === toPath) return
      await serializedAll([fromPath, toPath], async () => {
        if (!(await fileExists(fromPath))) {
          throw new Error(`${describe(from)} no longer exists.`)
        }
        if (!overwrite && (await fileExists(toPath))) {
          throw new Error(`A ${kind} named "${to}" already exists.`)
        }
        await fs.rename(fromPath, toPath)
      })
    },

    async update(dir, name, change) {
      const path = filePath(dir, name)
      await serialized(path, async () => {
        const loaded = await load(path, name)
        if (!loaded) return
        const next = change(loaded.value)
        if (next !== null) {
          await writeJsonAtomic(path, next)
        } else if (loaded.migrated) {
          await writeJsonAtomic(path, loaded.value)
        }
      })
    }
  }
}
