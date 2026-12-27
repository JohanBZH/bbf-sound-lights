import type { PadId } from '../../../shared/types/padId'
import { getAudioContext } from '../audio/audioContext'
import { decodeAndCacheSample, getCachedSample, pinSample } from '../audio/sampleCache'
import { releaseUnusedSamples } from '../audio/samplesInUse'
import {
  PAD_SAMPLE_MAX_SECONDS,
  PAD_SAMPLE_WARN_SECONDS,
  decodedAudioBytes,
  describeLength,
  formatBytes
} from '../audio/padSampleLimits'
import { useAppStore } from '../store/appStore'
import { trackName } from '../lib/trackName'

/**
 * The file's length in seconds if it can be found out without decoding it: already known to
 * the store (the file sits in a queue), or read from the file's headers by the main process.
 */
async function knownDuration(filePath: string): Promise<number | undefined> {
  const known = useAppStore.getState().trackDurations[filePath]
  if (known !== undefined) return known
  try {
    return (await window.api.getTrackDurations([filePath]))[filePath]
  } catch {
    return undefined // Not knowing is not a reason to refuse: the decode decides.
  }
}

/**
 * AD-5: decode-once, cache-by-path. Shared by every way of putting a sound on a pad (a file
 * dropped from the OS, a track dragged from a queue, the file picker), so the
 * decode-then-store-update sequence and the length limits exist in exactly one place.
 *
 * Order matters. The new file is decoded FIRST and the pad is only changed once that worked:
 * if the file is too long, or cannot be read or decoded, this rejects and the pad keeps its
 * previous sample, still playable. Only after the pad points at the new file is the old
 * one's audio released, and only if no other pad uses it.
 */
export async function assignSampleToPad(padId: PadId, filePath: string): Promise<void> {
  // A file another pad already holds is in memory once, however many pads play it: assigning
  // it again costs nothing, so there is nothing to refuse or to warn about.
  const alreadyInMemory = getCachedSample(filePath) !== undefined

  if (!alreadyInMemory) {
    // Checked before reading anything: decoding a file of several hours can take down the
    // whole window, and with it both decks.
    const seconds = await knownDuration(filePath)
    if (seconds !== undefined && seconds > PAD_SAMPLE_MAX_SECONDS) {
      const bytes = decodedAudioBytes(seconds, getAudioContext().sampleRate)
      throw new Error(
        `it is ${describeLength(seconds)} long. A pad keeps its whole sound uncompressed in ` +
          `memory (about ${formatBytes(bytes)} for this file), so pads take at most ` +
          `${describeLength(PAD_SAMPLE_MAX_SECONDS)}. Long tracks belong in a playlist.`
      )
    }
  }

  const buffer = await decodeAndCacheSample(filePath)
  // Nothing can run between these three lines (no await), so the pad never points at a file
  // whose audio is not in the cache.
  pinSample(filePath, buffer)
  useAppStore.getState().assignSample(padId, filePath, trackName(filePath))
  releaseUnusedSamples()

  if (!alreadyInMemory && buffer.duration > PAD_SAMPLE_WARN_SECONDS) {
    const bytes = decodedAudioBytes(buffer.duration, buffer.sampleRate, buffer.numberOfChannels)
    useAppStore.getState().pushNotice({
      kind: 'warning',
      key: `long-pad-sample:${filePath}`,
      message:
        `"${trackName(filePath)}" is ${describeLength(buffer.duration)} long: on a pad it ` +
        `takes about ${formatBytes(bytes)} of memory.`
    })
  }
}
