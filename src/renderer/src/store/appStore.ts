import { create } from 'zustand'

export type MidiConnectionStatus = 'connected' | 'disconnected'

export interface MidiConnectionState {
  status: MidiConnectionStatus
  deviceName: string | null
}

export interface AppState {
  midiConnection: MidiConnectionState
  setMidiConnection: (status: MidiConnectionStatus, deviceName: string | null) => void
}

export const useAppStore = create<AppState>()((set) => ({
  midiConnection: { status: 'disconnected', deviceName: null },
  setMidiConnection: (status, deviceName) => set({ midiConnection: { status, deviceName } })
}))
