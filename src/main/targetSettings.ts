import { promises as fs } from 'fs'
import type { TargetSettings } from '../shared/types/target'
import { normalizeTargetSettings } from '../shared/target/target'
import { serialized, writeJsonAtomic } from './jsonFile'

// The settings of "Cible" have their own file, apart from the sound meter's: saving the
// meter's settings re-opens the input device on purpose, which must not happen each time a
// band is nudged.

/** Never fails: a missing or damaged file gives the defaults. */
export async function readTargetSettings(filePath: string): Promise<TargetSettings> {
  try {
    return normalizeTargetSettings(JSON.parse(await fs.readFile(filePath, 'utf-8')))
  } catch {
    return normalizeTargetSettings(null)
  }
}

/** Writes valid settings whatever it is given, and returns what was written. */
export async function writeTargetSettings(filePath: string, raw: unknown): Promise<TargetSettings> {
  const settings = normalizeTargetSettings(raw)
  await serialized(filePath, () => writeJsonAtomic(filePath, settings))
  return settings
}
