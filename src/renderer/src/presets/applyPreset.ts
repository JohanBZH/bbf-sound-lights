import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { Preset } from '../../../shared/types/preset'
import type { PresetPadEntry } from '../../../shared/types/preset'
import { decodeAndCacheSample } from '../audio/sampleCache'
import { useAppStore } from '../store/appStore'

/**
 * AD-5: decode every referenced sample as part of the load itself, not lazily on first
 * trigger. A sample file that's missing/moved doesn't fail the whole load (per Story 3.3's
 * AC #2) -- that pad's filePath/sampleName are cleared (showing unassigned) while its other
 * settings (playbackMode, gainTrim) are kept, and the load commits everything in one
 * loadPreset() call so there's no partial/interleaved UI state mid-load.
 */
export async function applyPreset(preset: Preset): Promise<string[]> {
  const missingFilePaths: string[] = []
  const resolvedPads: Record<string, PresetPadEntry> = {}

  await Promise.all(
    ALL_PAD_IDS.map(async (padId) => {
      const entry = preset.pads[padId]
      if (!entry.filePath) {
        resolvedPads[padId] = entry
        return
      }

      try {
        await decodeAndCacheSample(entry.filePath)
        resolvedPads[padId] = entry
      } catch {
        missingFilePaths.push(entry.filePath)
        resolvedPads[padId] = { ...entry, filePath: null, sampleName: null }
      }
    })
  )

  useAppStore.getState().loadPreset(resolvedPads as Preset['pads'], preset.mixer)
  return missingFilePaths
}
