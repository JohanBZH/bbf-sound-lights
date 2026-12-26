import type { PadId } from '../../../shared/types/padId'
import { decodeAndCacheSample, pinSample } from '../audio/sampleCache'
import { releaseUnusedSamples } from '../audio/samplesInUse'
import { useAppStore } from '../store/appStore'
import { trackName } from '../lib/trackName'

/**
 * AD-5: decode-once, cache-by-path. Shared by both the drag-and-drop and click-to-assign
 * flows so the decode-then-store-update sequence exists in exactly one place.
 *
 * Order matters. The new file is decoded FIRST and the pad is only changed once that worked:
 * if the file cannot be read or decoded, this rejects and the pad keeps its previous sample,
 * still playable. Only after the pad points at the new file is the old one's audio released,
 * and only if no other pad uses it.
 */
export async function assignSampleToPad(padId: PadId, filePath: string): Promise<void> {
  const buffer = await decodeAndCacheSample(filePath)
  // Nothing can run between these three lines (no await), so the pad never points at a file
  // whose audio is not in the cache.
  pinSample(filePath, buffer)
  useAppStore.getState().assignSample(padId, filePath, trackName(filePath))
  releaseUnusedSamples()
}
