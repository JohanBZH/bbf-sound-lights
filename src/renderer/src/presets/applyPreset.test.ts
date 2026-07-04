import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPreset } from './applyPreset'
import { useAppStore } from '../store/appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { Preset } from '../../../shared/types/preset'

const decodeAndCacheSample = vi.fn<(filePath: string) => Promise<AudioBuffer>>()
vi.mock('../audio/sampleCache', () => ({
  decodeAndCacheSample: (filePath: string) => decodeAndCacheSample(filePath)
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
})
