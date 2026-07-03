import { describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'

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

  it('initializes all pads to not pressed', () => {
    const { pads } = useAppStore.getState()

    expect(Object.keys(pads).length).toBe(ALL_PAD_IDS.length)
    for (const padId of ALL_PAD_IDS) {
      expect(pads[padId]).toEqual({ pressed: false })
    }
  })

  it('padPressed marks the pad pressed without affecting others', () => {
    useAppStore.getState().padPressed('deck1-sampler-1')

    const { pads } = useAppStore.getState()
    expect(pads['deck1-sampler-1']).toEqual({ pressed: true })
    expect(pads['deck1-sampler-2']).toEqual({ pressed: false })
  })

  it('padReleased marks the pad not pressed', () => {
    useAppStore.getState().padPressed('deck1-loop-in')
    useAppStore.getState().padReleased('deck1-loop-in')

    expect(useAppStore.getState().pads['deck1-loop-in']).toEqual({ pressed: false })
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
})
