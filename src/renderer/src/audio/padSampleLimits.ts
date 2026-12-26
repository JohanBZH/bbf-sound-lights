import { formatDuration } from '../lib/formatDuration'

// How long a sound a pad may hold.
//
// A pad plays from an AudioBuffer: the whole sound decoded to raw samples and kept in memory,
// which is what lets it start the instant the pad is hit. The price is that the size in
// memory depends on the length of the sound and not on the size of the file:
//
//   seconds x sample rate x channels x 4 bytes (one 32-bit float per sample)
//
// At 48 kHz stereo that is about 22 MB per minute, whatever the format on disk. A 4-minute
// song is 88 MB, a 3-hour recording 3.9 GB. Tracks of that length belong in a playlist, which
// plays from the compressed file as it goes.
//
// Hence two thresholds: above the first the sound is loaded and the operator is told what it
// costs; above the second it is refused, before anything is read.
export const PAD_SAMPLE_WARN_SECONDS = 60
export const PAD_SAMPLE_MAX_SECONDS = 10 * 60

const BYTES_PER_SAMPLE = 4

/** Memory taken by a decoded sound of this length. Stereo unless told otherwise. */
export function decodedAudioBytes(seconds: number, sampleRate: number, channels = 2): number {
  return Math.round(seconds * sampleRate) * channels * BYTES_PER_SAMPLE
}

export function formatBytes(bytes: number): string {
  const megabytes = bytes / (1024 * 1024)
  return megabytes < 1000
    ? `${Math.max(1, Math.round(megabytes))} MB`
    : `${(megabytes / 1024).toFixed(1)} GB`
}

/** "4:12" under an hour, "3 h 02 min" from an hour up. */
export function describeLength(seconds: number): string {
  if (seconds < 3600) return formatDuration(seconds)
  const minutes = Math.floor(seconds / 60)
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}
