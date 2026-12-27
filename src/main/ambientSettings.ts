import { promises as fs } from 'fs'
import type { AmbientSettings } from '../shared/types/ambient'
import { normalizeAmbientSettings } from '../shared/ambient/ambient'
import { serialized, writeJsonAtomic } from './jsonFile'

// The backgrounds of "Ambiance": the list of files, which one is shown, and how it is placed.
// A file of its own, like each other group of settings.

/** Never fails: a missing or damaged file gives the defaults. */
export async function readAmbientSettings(filePath: string): Promise<AmbientSettings> {
  try {
    return normalizeAmbientSettings(JSON.parse(await fs.readFile(filePath, 'utf-8')))
  } catch {
    return normalizeAmbientSettings(null)
  }
}

/** Writes valid settings whatever it is given, and returns what was written. */
export async function writeAmbientSettings(
  filePath: string,
  raw: unknown
): Promise<AmbientSettings> {
  const settings = normalizeAmbientSettings(raw)
  await serialized(filePath, () => writeJsonAtomic(filePath, settings))
  return settings
}
