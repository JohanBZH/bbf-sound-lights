import type { PadId } from '../../../shared/types/padId'
import { decodeAndCacheSample, releaseSample } from '../audio/sampleCache'
import { useAppStore } from '../store/appStore'

function baseNameWithoutExtension(filePath: string): string {
  const fileName = filePath.split('/').pop() ?? filePath
  const dotIndex = fileName.lastIndexOf('.')
  return dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName
}

/**
 * AD-5: decode-once, cache-by-path, replace-not-duplicate on reassignment. Shared by both
 * the drag-and-drop and click-to-assign flows so the decode-then-store-update sequence
 * exists in exactly one place.
 */
export async function assignSampleToPad(padId: PadId, filePath: string): Promise<void> {
  const previousFilePath = useAppStore.getState().pads[padId].filePath
  if (previousFilePath && previousFilePath !== filePath) {
    releaseSample(previousFilePath)
  }

  await decodeAndCacheSample(filePath)
  useAppStore.getState().assignSample(padId, filePath, baseNameWithoutExtension(filePath))
}
