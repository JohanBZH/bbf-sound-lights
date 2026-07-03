let sharedContext: AudioContext | null = null

/**
 * Story 1.7's audio playback engine must reuse this singleton, not construct its own
 * AudioContext -- browsers/Electron discourage multiple concurrent contexts.
 */
export function getAudioContext(): AudioContext {
  if (!sharedContext) {
    sharedContext = new AudioContext()
  }
  return sharedContext
}
