import { DEFAULT_AMBIENT_SETTINGS, type AmbientSettings } from '../../../shared/types/ambient'

// "Ambiance" slice of the single app store (AD-3): the list of backgrounds, which one is
// selected and how it is placed. Loading, saving and showing live in ambientController.

export interface AmbientState {
  settings: AmbientSettings
}

export interface AmbientSlice {
  ambient: AmbientState
  setAmbientSettings: (settings: AmbientSettings) => void
}

export const initialAmbientState: AmbientState = { settings: DEFAULT_AMBIENT_SETTINGS }

type SetState = (partial: Partial<AmbientSlice>) => void

export function createAmbientSlice(set: SetState): AmbientSlice {
  return {
    ambient: initialAmbientState,
    setAmbientSettings: (settings) => set({ ambient: { settings } })
  }
}
