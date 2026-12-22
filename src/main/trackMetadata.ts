import { parseFile } from 'music-metadata'

/**
 * Reads each file's duration from its container headers (WAV fmt/data chunks, FLAC
 * STREAMINFO, MP3 Xing/VBRI or bitrate estimate, Ogg granule position) without decoding
 * audio, so a whole playlist can be measured as soon as it is loaded on a deck instead of
 * waiting for the playback <audio> element to fire loadedmetadata.
 *
 * Unreadable or unparseable files are left out of the result rather than failing the batch:
 * one corrupt or moved file must not hide every other track's duration.
 */
export async function readTrackDurations(filePaths: string[]): Promise<Record<string, number>> {
  const entries = await Promise.all(
    filePaths.map(async (filePath): Promise<[string, number] | null> => {
      try {
        const { format } = await parseFile(filePath, { skipCovers: true })
        return format.duration !== undefined && Number.isFinite(format.duration)
          ? [filePath, format.duration]
          : null
      } catch {
        return null
      }
    })
  )
  return Object.fromEntries(entries.filter((entry): entry is [string, number] => entry !== null))
}
