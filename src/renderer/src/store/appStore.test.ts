import { describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'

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
})
