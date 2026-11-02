import { promises as fs } from 'fs'
import { dirname } from 'path'
import { DEFAULT_SOUNDCHECK_SETTINGS, type SoundcheckSettings } from '../shared/types/soundcheck'

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Accepts anything (a hand-edited file, a renderer payload) and returns valid settings, falling
 * back to the default field by field. A scale whose top is not above its bottom is rejected as a
 * whole, since it would make every score 0.
 */
export function normalizeSettings(raw: unknown): SoundcheckSettings {
  const input = (raw ?? {}) as Partial<SoundcheckSettings>
  const device =
    input.device === 'usb' || input.device === 'internal'
      ? input.device
      : DEFAULT_SOUNDCHECK_SETTINGS.device
  const scale = input.scale
  const validScale =
    scale && isFiniteNumber(scale.bottomDbfs) && isFiniteNumber(scale.topDbfs)
      ? scale.topDbfs > scale.bottomDbfs
      : false
  return {
    device,
    scale: validScale
      ? { bottomDbfs: scale!.bottomDbfs, topDbfs: scale!.topDbfs }
      : { ...DEFAULT_SOUNDCHECK_SETTINGS.scale }
  }
}

export async function readSettings(filePath: string): Promise<SoundcheckSettings> {
  try {
    return normalizeSettings(JSON.parse(await fs.readFile(filePath, 'utf-8')))
  } catch {
    return normalizeSettings(null)
  }
}

export async function writeSettings(filePath: string, settings: SoundcheckSettings): Promise<void> {
  await fs.mkdir(dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(settings, null, 2), 'utf-8')
}
