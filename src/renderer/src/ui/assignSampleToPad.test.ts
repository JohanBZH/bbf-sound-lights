// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assignSampleToPad } from './assignSampleToPad'
import { applyPreset } from '../presets/applyPreset'
import { getCachedSample, retainSamples } from '../audio/sampleCache'
import { useAppStore } from '../store/appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import { DEFAULT_MIXER, DEFAULT_PAD_ENTRY } from '../../../shared/presetFormat'
import type { Preset } from '../../../shared/types/preset'

// The real sample cache, the real store and the real assignment code, on top of a fake
// decoder: what is under test is who keeps which decoded buffer alive, and that only shows
// when those three work together.

const unreadable = new Set<string>()
const readFileBytes = vi.fn((filePath: string) =>
  unreadable.has(filePath)
    ? Promise.reject(new Error(`ENOENT: no such file or directory, open '${filePath}'`))
    : Promise.resolve(new ArrayBuffer(4))
)
const decodeAudioData = vi.fn(() => Promise.resolve({ duration: 1 } as AudioBuffer))
const decoded = (seconds: number): AudioBuffer =>
  ({ duration: seconds, sampleRate: 48000, numberOfChannels: 2 }) as AudioBuffer

// What the main process reads from file headers: a length for the files listed here, nothing
// for the others (a file it cannot parse is simply absent from its answer).
const headerDurations = new Map<string, number>()
const getTrackDurations = vi.fn((filePaths: string[]) =>
  Promise.resolve(
    Object.fromEntries(
      filePaths
        .filter((filePath) => headerDurations.has(filePath))
        .map((filePath) => [filePath, headerDurations.get(filePath)!])
    )
  )
)

vi.stubGlobal(
  'AudioContext',
  class {
    sampleRate = 48000
    decodeAudioData = decodeAudioData
  }
)
Object.defineProperty(window, 'api', {
  configurable: true,
  value: { readFileBytes, getTrackDurations }
})

function presetWith(files: Partial<Record<string, string>>): Preset {
  return {
    pads: Object.fromEntries(
      ALL_PAD_IDS.map((padId) => [
        padId,
        files[padId]
          ? { ...DEFAULT_PAD_ENTRY, filePath: files[padId], sampleName: padId }
          : { ...DEFAULT_PAD_ENTRY }
      ])
    ) as Preset['pads'],
    mixer: DEFAULT_MIXER
  }
}

beforeEach(async () => {
  unreadable.clear()
  headerDurations.clear()
  await applyPreset(presetWith({})) // every pad unassigned
  retainSamples([])
  useAppStore.setState({ trackDurations: {}, notices: [] })
  readFileBytes.mockClear()
  decodeAudioData.mockClear()
  getTrackDurations.mockClear()
})

describe('assignSampleToPad', () => {
  it('decodes the file and assigns it to the pad with a base-name-without-extension label', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')

    expect(readFileBytes).toHaveBeenCalledWith('/music/kick.wav')
    const pad = useAppStore.getState().pads['deck1-loop-in']
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(getCachedSample('/music/kick.wav')).toBeDefined()
  })

  it('frees the previous sample when the pad was the only one using it', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')
    await assignSampleToPad('deck1-loop-in', '/music/snare.wav')

    expect(getCachedSample('/music/kick.wav')).toBeUndefined()
    expect(getCachedSample('/music/snare.wav')).toBeDefined()
  })

  // Regression: reassigning a pad dropped its previous file from the cache without looking
  // at the other pads. A second pad holding the same file kept its label and went silent.
  it('keeps a sample another pad still uses when one of the two pads is reassigned', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/thunder.wav')
    await assignSampleToPad('deck2-loop-in', '/music/thunder.wav')

    await assignSampleToPad('deck1-loop-in', '/music/rain.wav')

    expect(useAppStore.getState().pads['deck2-loop-in'].filePath).toBe('/music/thunder.wav')
    expect(getCachedSample('/music/thunder.wav')).toBeDefined()
    expect(getCachedSample('/music/rain.wav')).toBeDefined()
  })

  it('reassigning the same file to the same pad keeps it loaded and does not decode again', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')

    expect(decodeAudioData).toHaveBeenCalledTimes(1)
    expect(getCachedSample('/music/kick.wav')).toBeDefined()
  })

  // Regression: the previous sample was released BEFORE the new file was decoded. When the
  // new file turned out to be unreadable, the pad still showed its old sample, whose audio
  // was gone: the pad lit up on press and played nothing.
  it('a file that cannot be loaded rejects and leaves the pad with its previous, playable sample', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')
    unreadable.add('/music/gone.wav')

    await expect(assignSampleToPad('deck1-loop-in', '/music/gone.wav')).rejects.toThrow('ENOENT')

    expect(useAppStore.getState().pads['deck1-loop-in']).toMatchObject({
      filePath: '/music/kick.wav',
      sampleName: 'kick'
    })
    expect(getCachedSample('/music/kick.wav')).toBeDefined()
  })

  it('two assignments running at the same time both end up loaded', async () => {
    await Promise.all([
      assignSampleToPad('deck1-loop-in', '/music/kick.wav'),
      assignSampleToPad('deck2-loop-in', '/music/snare.wav')
    ])

    expect(getCachedSample('/music/kick.wav')).toBeDefined()
    expect(getCachedSample('/music/snare.wav')).toBeDefined()
  })
})

// A pad keeps its whole sound decoded in memory: about 22 MB per minute of stereo audio,
// whatever the file weighs on disk. See audio/padSampleLimits.ts.
describe('assignSampleToPad and the length of the sound', () => {
  const notices = (): { kind: string; message: string; count: number }[] =>
    useAppStore.getState().notices

  it('refuses a file over the limit before reading a single byte of it', async () => {
    await assignSampleToPad('deck1-loop-in', '/music/kick.wav')
    headerDurations.set('/music/three-hour-mix.mp3', 3 * 3600 + 2 * 60)
    readFileBytes.mockClear()

    await expect(assignSampleToPad('deck1-loop-in', '/music/three-hour-mix.mp3')).rejects.toThrow(
      /3 h 02 min long.*about 3\.9 GB.*at most 10:00.*playlist/
    )

    expect(readFileBytes).not.toHaveBeenCalled()
    expect(decodeAudioData).toHaveBeenCalledTimes(1) // the kick, not the mix
    // The pad keeps what it had, still playable.
    expect(useAppStore.getState().pads['deck1-loop-in'].filePath).toBe('/music/kick.wav')
    expect(getCachedSample('/music/kick.wav')).toBeDefined()
  })

  it('goes by the length the store already knows, without asking the main process', async () => {
    useAppStore.setState({ trackDurations: { '/music/long-set.flac': 45 * 60 } })

    await expect(assignSampleToPad('deck1-loop-in', '/music/long-set.flac')).rejects.toThrow(
      /45:00 long/
    )

    expect(getTrackDurations).not.toHaveBeenCalled()
    expect(readFileBytes).not.toHaveBeenCalled()
  })

  it('accepts a file exactly at the limit', async () => {
    headerDurations.set('/music/ten-minutes.wav', 600)
    decodeAudioData.mockResolvedValueOnce(decoded(600))

    await assignSampleToPad('deck1-loop-in', '/music/ten-minutes.wav')

    expect(useAppStore.getState().pads['deck1-loop-in'].filePath).toBe('/music/ten-minutes.wav')
  })

  it('loads a sound of a few minutes and says what it costs in memory', async () => {
    headerDurations.set('/music/song.mp3', 240)
    decodeAudioData.mockResolvedValueOnce(decoded(240))

    await assignSampleToPad('deck1-loop-in', '/music/song.mp3')

    expect(useAppStore.getState().pads['deck1-loop-in'].filePath).toBe('/music/song.mp3')
    expect(notices()).toHaveLength(1)
    expect(notices()[0]).toMatchObject({
      kind: 'warning',
      message: '"song" is 4:00 long: on a pad it takes about 88 MB of memory.'
    })
  })

  it('says nothing for a sound of a minute or less', async () => {
    decodeAudioData.mockResolvedValueOnce(decoded(60))

    await assignSampleToPad('deck1-loop-in', '/music/jingle.wav')

    expect(notices()).toEqual([])
  })

  // Not knowing the length is not a reason to refuse a file: most of them are short.
  it('loads a file whose length cannot be read from its headers', async () => {
    getTrackDurations.mockRejectedValueOnce(new Error('IPC failed'))

    await assignSampleToPad('deck1-loop-in', '/music/odd-header.ogg')
    await assignSampleToPad('deck2-loop-in', '/music/no-header.wav')

    expect(useAppStore.getState().pads['deck1-loop-in'].filePath).toBe('/music/odd-header.ogg')
    expect(useAppStore.getState().pads['deck2-loop-in'].filePath).toBe('/music/no-header.wav')
  })

  // The same file on a second pad is the same buffer: no more memory, so no second warning,
  // and nothing to look up.
  it('puts a file another pad already holds on a second pad without checking or warning again', async () => {
    headerDurations.set('/music/song.mp3', 240)
    decodeAudioData.mockResolvedValueOnce(decoded(240))
    await assignSampleToPad('deck1-loop-in', '/music/song.mp3')
    getTrackDurations.mockClear()

    await assignSampleToPad('deck2-loop-in', '/music/song.mp3')

    expect(useAppStore.getState().pads['deck2-loop-in'].filePath).toBe('/music/song.mp3')
    expect(getTrackDurations).not.toHaveBeenCalled()
    expect(notices()).toHaveLength(1)
    expect(notices()[0].count).toBe(1)
  })
})

describe('applyPreset and the sample cache', () => {
  // Regression: nothing was ever released when a preset replaced another, so every preset
  // loaded during a session stayed decoded in memory until the app closed.
  it('frees the samples of the preset it replaces, keeping the ones both use', async () => {
    await applyPreset(
      presetWith({ 'deck1-loop-in': '/a/intro.wav', 'deck1-loop-out': '/a/shared.wav' })
    )

    await applyPreset(
      presetWith({ 'deck1-loop-in': '/b/outro.wav', 'deck2-loop-in': '/a/shared.wav' })
    )

    expect(getCachedSample('/a/intro.wav')).toBeUndefined()
    expect(getCachedSample('/a/shared.wav')).toBeDefined()
    expect(getCachedSample('/b/outro.wav')).toBeDefined()
  })

  it('one sample on several pads is read and decoded once', async () => {
    await applyPreset(
      presetWith({
        'deck1-loop-in': '/a/thunder.wav',
        'deck1-loop-out': '/a/thunder.wav',
        'deck2-loop-in': '/a/thunder.wav'
      })
    )

    expect(readFileBytes).toHaveBeenCalledTimes(1)
    expect(decodeAudioData).toHaveBeenCalledTimes(1)
  })

  it('a pad whose file is missing ends up unassigned, and the others stay playable', async () => {
    unreadable.add('/a/gone.wav')

    const missing = await applyPreset(
      presetWith({ 'deck1-loop-in': '/a/gone.wav', 'deck1-loop-out': '/a/here.wav' })
    )

    expect(missing).toEqual(['/a/gone.wav'])
    expect(useAppStore.getState().pads['deck1-loop-in'].filePath).toBeNull()
    expect(getCachedSample('/a/here.wav')).toBeDefined()
  })
})
