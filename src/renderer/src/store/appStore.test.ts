import { describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { PresetPadEntry } from '../../../shared/types/preset'

describe('appStore', () => {
  it('starts disconnected with no device name', () => {
    const state = useAppStore.getState()

    expect(state.midiConnection).toEqual({ status: 'disconnected', deviceName: null })
  })

  it('setMidiConnection updates status and device name', () => {
    useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')

    expect(useAppStore.getState().midiConnection).toEqual({
      status: 'connected',
      deviceName: 'DJControl Instinct'
    })
  })

  it('setMidiConnection back to disconnected clears the device name', () => {
    useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')
    useAppStore.getState().setMidiConnection('disconnected', null)

    expect(useAppStore.getState().midiConnection).toEqual({
      status: 'disconnected',
      deviceName: null
    })
  })

  it('initializes all pads to not pressed, no sample assigned', () => {
    const { pads } = useAppStore.getState()

    expect(Object.keys(pads).length).toBe(ALL_PAD_IDS.length)
    for (const padId of ALL_PAD_IDS) {
      expect(pads[padId]).toEqual({
        pressed: false,
        filePath: null,
        sampleName: null,
        playbackMode: 'toggle-play-stop',
        gainTrim: 1,
        playing: false
      })
    }
  })

  it('assignSample sets filePath and sampleName without affecting other pads', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')

    const { pads } = useAppStore.getState()
    expect(pads['deck1-sampler-1'].filePath).toBe('/music/kick.wav')
    expect(pads['deck1-sampler-1'].sampleName).toBe('kick')
    expect(pads['deck1-sampler-2'].filePath).toBeNull()
  })

  it('assignSample replaces a previous assignment on the same pad', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/snare.wav', 'snare')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.filePath).toBe('/music/snare.wav')
    expect(pad.sampleName).toBe('snare')
  })

  it('renamePad updates only sampleName, leaving filePath untouched', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().renamePad('deck1-sampler-1', 'my kick')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.sampleName).toBe('my kick')
    expect(pad.filePath).toBe('/music/kick.wav')
  })

  it('padPressed marks the pad pressed without affecting others', () => {
    useAppStore.getState().padPressed('deck1-sampler-1')

    const { pads } = useAppStore.getState()
    expect(pads['deck1-sampler-1'].pressed).toBe(true)
    expect(pads['deck1-sampler-2'].pressed).toBe(false)
  })

  it('padReleased marks the pad not pressed', () => {
    useAppStore.getState().padPressed('deck1-loop-in')
    useAppStore.getState().padReleased('deck1-loop-in')

    expect(useAppStore.getState().pads['deck1-loop-in'].pressed).toBe(false)
  })

  it('padPressed/padReleased preserve an existing sample assignment', () => {
    useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-loop-in')

    const pad = useAppStore.getState().pads['deck1-loop-in']
    expect(pad.pressed).toBe(true)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
  })

  it('setPlaybackMode updates only the given pad, preserving other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck1-sampler-1', 'loop')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.playbackMode).toBe('loop')
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(useAppStore.getState().pads['deck1-sampler-2'].playbackMode).toBe('toggle-play-stop')
  })

  it('setGainTrim updates only the given pad, preserving other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setGainTrim('deck1-sampler-1', 0.5)

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.gainTrim).toBe(0.5)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(useAppStore.getState().pads['deck1-sampler-2'].gainTrim).toBe(1)
  })

  it('padPressed on an unassigned pad never sets playing', () => {
    useAppStore.getState().padPressed('deck1-sampler-3')

    expect(useAppStore.getState().pads['deck1-sampler-3'].playing).toBe(false)
  })

  it('padPressed on a one-shot-retrigger pad sets playing true and stays true on repeated presses', () => {
    useAppStore.getState().assignSample('deck2-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-1', 'one-shot-retrigger')

    useAppStore.getState().padPressed('deck2-sampler-1')
    expect(useAppStore.getState().pads['deck2-sampler-1'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-1')
    expect(useAppStore.getState().pads['deck2-sampler-1'].playing).toBe(true)
  })

  it('padPressed on a toggle-play-stop pad flips playing on each press', () => {
    useAppStore.getState().assignSample('deck2-sampler-2', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-2', 'toggle-play-stop')

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(false)

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(true)
  })

  it('padPressed on a loop pad flips playing (arm/disarm) on each press', () => {
    useAppStore.getState().assignSample('deck2-sampler-3', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-3', 'loop')

    useAppStore.getState().padPressed('deck2-sampler-3')
    expect(useAppStore.getState().pads['deck2-sampler-3'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-3')
    expect(useAppStore.getState().pads['deck2-sampler-3'].playing).toBe(false)
  })

  it('padPlaybackEnded sets playing false without touching other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-4', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-sampler-4')
    useAppStore.getState().padPlaybackEnded('deck1-sampler-4')

    const pad = useAppStore.getState().pads['deck1-sampler-4']
    expect(pad.playing).toBe(false)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(pad.playbackMode).toBe('toggle-play-stop')
    expect(pad.gainTrim).toBe(1)
  })

  it('padPlaybackEnded is idempotent when playing is already false', () => {
    useAppStore.getState().padPlaybackEnded('deck1-sampler-2')

    expect(useAppStore.getState().pads['deck1-sampler-2'].playing).toBe(false)
  })

  it('setChannelVolume updates only the given channel', () => {
    useAppStore.getState().setChannelVolume(1, 0.75)

    const { mixer } = useAppStore.getState()
    expect(mixer.channel1.volume).toBe(0.75)
    expect(mixer.channel2.volume).not.toBe(0.75)
  })

  it('setEq updates only the given channel and band', () => {
    useAppStore.getState().setEq(2, 'high', 0.9)

    const { mixer } = useAppStore.getState()
    expect(mixer.channel2.eqHigh).toBe(0.9)
    expect(mixer.channel1.eqHigh).not.toBe(0.9)
    expect(mixer.channel2.eqMid).not.toBe(0.9)
  })

  it('setCrossfader updates the crossfader value', () => {
    useAppStore.getState().setCrossfader(0.1)

    expect(useAppStore.getState().mixer.crossfader).toBe(0.1)
  })

  it('loadPreset replaces every pad and the full mixer, resetting pressed/playing to false', () => {
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck2-hotcue-1-clear': {
          ...state.pads['deck2-hotcue-1-clear'],
          playing: false,
          pressed: false
        }
      }
    }))
    useAppStore.getState().assignSample('deck2-hotcue-1-clear', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-hotcue-1-clear', 'toggle-play-stop')
    useAppStore.getState().padPressed('deck2-hotcue-1-clear')
    expect(useAppStore.getState().pads['deck2-hotcue-1-clear'].playing).toBe(true)

    const presetPads = Object.fromEntries(
      ALL_PAD_IDS.map((padId) => [
        padId,
        {
          filePath: `/presets/${padId}.wav`,
          sampleName: padId,
          playbackMode: 'loop' as const,
          gainTrim: 0.42
        }
      ])
    ) as Record<(typeof ALL_PAD_IDS)[number], PresetPadEntry>
    const presetMixer = {
      channel1: { volume: 0.11, eqHigh: 0.2, eqMid: 0.3, eqLow: 0.4 },
      channel2: { volume: 0.55, eqHigh: 0.6, eqMid: 0.7, eqLow: 0.8 },
      crossfader: 0.9
    }

    useAppStore.getState().loadPreset(presetPads, presetMixer)

    const state = useAppStore.getState()
    expect(state.mixer).toEqual(presetMixer)
    for (const padId of ALL_PAD_IDS) {
      expect(state.pads[padId]).toEqual({
        filePath: `/presets/${padId}.wav`,
        sampleName: padId,
        playbackMode: 'loop',
        gainTrim: 0.42,
        pressed: false,
        playing: false
      })
    }
  })
})
