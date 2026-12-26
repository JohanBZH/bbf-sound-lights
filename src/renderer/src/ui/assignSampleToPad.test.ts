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

vi.stubGlobal(
  'AudioContext',
  class {
    decodeAudioData = decodeAudioData
  }
)
Object.defineProperty(window, 'api', { configurable: true, value: { readFileBytes } })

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
  await applyPreset(presetWith({})) // every pad unassigned
  retainSamples([])
  readFileBytes.mockClear()
  decodeAudioData.mockClear()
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
