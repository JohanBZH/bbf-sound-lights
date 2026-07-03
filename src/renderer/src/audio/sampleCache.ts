import { getAudioContext } from './audioContext'

// AD-5: decode once, cache by file path. Every subsequent trigger reuses this AudioBuffer
// via a fresh AudioBufferSourceNode (Story 1.7) -- never a re-decode.
const cache = new Map<string, AudioBuffer>()

export async function decodeAndCacheSample(filePath: string): Promise<AudioBuffer> {
  const cached = cache.get(filePath)
  if (cached) {
    return cached
  }

  const bytes = await window.api.readFileBytes(filePath)
  const buffer = await getAudioContext().decodeAudioData(bytes)
  cache.set(filePath, buffer)
  return buffer
}

export function releaseSample(filePath: string): void {
  cache.delete(filePath)
}

export function getCachedSample(filePath: string): AudioBuffer | undefined {
  return cache.get(filePath)
}
