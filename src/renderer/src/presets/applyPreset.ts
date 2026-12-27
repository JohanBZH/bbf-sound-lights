import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { Preset } from '../../../shared/types/preset'
import type { PresetPadEntry } from '../../../shared/types/preset'
import { DEFAULT_PAD_ENTRY } from '../../../shared/presetFormat'
import { decodeAndCacheSample, pinSample } from '../audio/sampleCache'
import { releaseUnusedSamples } from '../audio/samplesInUse'
import { useAppStore } from '../store/appStore'

/**
 * AD-5: decode every referenced sample as part of the load itself, not lazily on first
 * trigger. A sample file that's missing/moved doesn't fail the whole load (per Story 3.3's
 * AC #2) -- that pad's filePath/sampleName are cleared (showing unassigned) while its other
 * settings (playbackMode, gainTrim) are kept, and the load commits everything in one
 * loadPreset() call so there's no partial/interleaved UI state mid-load.
 *
 * Returns the files that could not be loaded, each listed once.
 */
export async function applyPreset(preset: Preset): Promise<string[]> {
  const missingFilePaths = new Set<string>()
  const decoded = new Map<string, AudioBuffer>()
  const resolvedPads: Record<string, PresetPadEntry> = {}

  await Promise.all(
    ALL_PAD_IDS.map(async (padId) => {
      // The main process completes every preset it reads; the fallback keeps this function
      // correct for a preset built any other way.
      const entry = preset.pads[padId] ?? DEFAULT_PAD_ENTRY
      if (!entry.filePath) {
        resolvedPads[padId] = entry
        return
      }

      try {
        decoded.set(entry.filePath, await decodeAndCacheSample(entry.filePath))
        resolvedPads[padId] = entry
      } catch {
        missingFilePaths.add(entry.filePath)
        resolvedPads[padId] = { ...entry, filePath: null, sampleName: null }
      }
    })
  )

  // One synchronous step: make sure every decoded buffer is in the cache, point the pads at
  // them, then free the audio of the preset this one replaces.
  for (const [filePath, buffer] of decoded) {
    pinSample(filePath, buffer)
  }
  useAppStore.getState().loadPreset(resolvedPads as Preset['pads'], preset.mixer)
  releaseUnusedSamples()

  return [...missingFilePaths]
}
