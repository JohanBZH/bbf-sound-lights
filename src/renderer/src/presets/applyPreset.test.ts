import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPreset } from './applyPreset'
import { useAppStore } from '../store/appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { Preset } from '../../../shared/types/preset'

const decodeAndCacheSample = vi.fn<(filePath: string) => Promise<AudioBuffer>>()
const pinSample = vi.fn<(filePath: string, buffer: AudioBuffer) => void>()
const retainSamples = vi.fn<(filePaths: Iterable<string>) => void>()
vi.mock('../audio/sampleCache', () => ({
  decodeAndCacheSample: (filePath: string) => decodeAndCacheSample(filePath),
  pinSample: (filePath: string, buffer: AudioBuffer) => pinSample(filePath, buffer),
  retainSamples: (filePaths: Iterable<string>) => retainSamples(filePaths)
}))

function buildPreset(overrides: Partial<Record<string, string | null>> = {}): Preset {
  return {
    pads: Object.fromEntries(
      ALL_PAD_IDS.map((padId) => [
        padId,
        {
          filePath: padId in overrides ? overrides[padId] : null,
          sampleName: padId in overrides && overrides[padId] ? padId : null,
          playbackMode: 'toggle-play-stop',
          gainTrim: 0.6
        }
      ])
    ) as Preset['pads'],
    mixer: {
      channel1: { volume: 0.5, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
      channel2: { volume: 0.5, eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5 },
      crossfader: 0.5
    }
  }
}

beforeEach(() => {
  decodeAndCacheSample.mockReset()
  decodeAndCacheSample.mockResolvedValue({} as AudioBuffer)
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('applyPreset', () => {
  it('commits every pad as-is and returns no missing paths when all samples decode successfully', async () => {
    const preset = buildPreset({ 'deck1-sampler-1': '/music/kick.wav' })

    const missing = await applyPreset(preset)

    expect(missing).toEqual([])
    expect(useAppStore.getState().pads['deck1-sampler-1'].filePath).toBe('/music/kick.wav')
    expect(useAppStore.getState().pads['deck1-sampler-1'].sampleName).toBe('deck1-sampler-1')
    expect(useAppStore.getState().mixer).toEqual(preset.mixer)
  })

  it('nulls filePath/sampleName for a pad whose sample fails to decode, keeping its other fields, and reports it as missing', async () => {
    const preset = buildPreset({ 'deck1-sampler-2': '/music/missing.wav' })
    decodeAndCacheSample.mockImplementation((filePath: string) =>
      filePath === '/music/missing.wav'
        ? Promise.reject(new Error('ENOENT'))
        : Promise.resolve({} as AudioBuffer)
    )

    const missing = await applyPreset(preset)

    expect(missing).toEqual(['/music/missing.wav'])
    const pad = useAppStore.getState().pads['deck1-sampler-2']
    expect(pad.filePath).toBeNull()
    expect(pad.sampleName).toBeNull()
    expect(pad.playbackMode).toBe('toggle-play-stop')
    expect(pad.gainTrim).toBe(0.6)
  })

  it('does not throw and still applies every other setting when every referenced sample is missing', async () => {
    const preset = buildPreset({
      'deck1-sampler-1': '/music/a.wav',
      'deck1-sampler-2': '/music/b.wav'
    })
    decodeAndCacheSample.mockRejectedValue(new Error('ENOENT'))

    const missing = await applyPreset(preset)

    expect(missing.sort()).toEqual(['/music/a.wav', '/music/b.wav'])
    expect(useAppStore.getState().mixer).toEqual(preset.mixer)
  })

  it('does not attempt to decode a pad with no filePath', async () => {
    const preset = buildPreset()

    await applyPreset(preset)

    expect(decodeAndCacheSample).not.toHaveBeenCalled()
  })

  it('lists a missing file once even when several pads use it', async () => {
    const preset = buildPreset({
      'deck1-sampler-1': '/music/gone.wav',
      'deck1-sampler-2': '/music/gone.wav'
    })
    decodeAndCacheSample.mockRejectedValue(new Error('ENOENT'))

    expect(await applyPreset(preset)).toEqual(['/music/gone.wav'])
  })

  // Regression: a preset saved before a pad existed has no entry for it. Reading
  // `entry.filePath` on the missing entry threw, and the whole preset failed to load.
  it('loads a preset that lacks some pads, leaving those pads unassigned', async () => {
    const preset = buildPreset({ 'deck1-sampler-1': '/music/kick.wav' })
    delete (preset.pads as Partial<Preset['pads']>)['deck2-extra-3']

    await expect(applyPreset(preset)).resolves.toEqual([])

    const pads = useAppStore.getState().pads
    expect(pads['deck1-sampler-1'].filePath).toBe('/music/kick.wav')
    expect(pads['deck2-extra-3']).toMatchObject({ filePath: null, playing: false })
  })

  it('pins each decoded buffer, then frees the samples the new preset no longer uses', async () => {
    const buffer = { duration: 2 } as AudioBuffer
    decodeAndCacheSample.mockResolvedValue(buffer)
    const preset = buildPreset({ 'deck1-sampler-1': '/music/kick.wav' })

    await applyPreset(preset)

    expect(pinSample).toHaveBeenCalledWith('/music/kick.wav', buffer)
    expect(retainSamples).toHaveBeenCalledTimes(1)
    expect([...retainSamples.mock.calls[0][0]]).toEqual(['/music/kick.wav'])
  })
})
