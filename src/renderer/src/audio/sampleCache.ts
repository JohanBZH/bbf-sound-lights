import { getAudioContext } from './audioContext'

// AD-5: decode once, cache by file path. Every subsequent trigger reuses this AudioBuffer
// via a fresh AudioBufferSourceNode (Story 1.7) -- never a re-decode.
//
// Ownership: the cache is keyed by file path, and several pads can point at the same file.
// So an entry is never dropped because one pad stopped using it. It is dropped when no pad
// uses it any more, which is what retainSamples() computes from the full list of paths in
// use. (Dropping "the previous file of the pad being reassigned" looked equivalent and was
// not: it silenced every other pad that still held that file.)
const cache = new Map<string, AudioBuffer>()

// Decodes in progress, so two requests for the same file made at the same moment (a preset
// with one sample on several pads) share one read and one decode.
const decoding = new Map<string, Promise<AudioBuffer>>()

export function decodeAndCacheSample(filePath: string): Promise<AudioBuffer> {
  const cached = cache.get(filePath)
  if (cached) {
    return Promise.resolve(cached)
  }
  const inProgress = decoding.get(filePath)
  if (inProgress) {
    return inProgress
  }

  const decode = (async () => {
    try {
      const bytes = await window.api.readFileBytes(filePath)
      const buffer = await getAudioContext().decodeAudioData(bytes)
      cache.set(filePath, buffer)
      return buffer
    } finally {
      decoding.delete(filePath)
    }
  })()
  decoding.set(filePath, decode)
  return decode
}

/**
 * Puts a decoded buffer (back) in the cache. Called right before a pad is pointed at the
 * file, in the same synchronous step: between the moment a decode finished and the moment its
 * caller resumes, another assignment may have run retainSamples() and dropped the entry
 * because no pad referenced it yet.
 */
export function pinSample(filePath: string, buffer: AudioBuffer): void {
  cache.set(filePath, buffer)
}

/** Drops every cached buffer whose file is not in `filePathsInUse`. */
export function retainSamples(filePathsInUse: Iterable<string>): void {
  const inUse = new Set(filePathsInUse)
  for (const filePath of cache.keys()) {
    if (!inUse.has(filePath)) {
      cache.delete(filePath)
    }
  }
}

export function getCachedSample(filePath: string): AudioBuffer | undefined {
  return cache.get(filePath)
}
