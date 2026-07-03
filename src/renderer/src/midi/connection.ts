import { useAppStore } from '../store/appStore'

interface NamedMidiPort {
  name: string | null
}

/**
 * Substring match (not exact equality) since USB MIDI name strings vary by OS/driver --
 * confirmed 2026-07-03 against real hardware: this device reports as
 * "Hercules DJControl Instinct MID" (ALSA truncates client names to 32 chars).
 */
export function findHerculesPort<T extends NamedMidiPort>(ports: T[]): T | undefined {
  return ports.find((port) => port.name?.toLowerCase().includes('djcontrol instinct'))
}

function updateConnectionFromAccess(midiAccess: MIDIAccess): void {
  const inputs = Array.from(midiAccess.inputs.values())
  const matched = findHerculesPort(inputs)

  useAppStore
    .getState()
    .setMidiConnection(matched ? 'connected' : 'disconnected', matched?.name ?? null)
}

export async function initMidiConnection(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) {
    useAppStore.getState().setMidiConnection('disconnected', null)
    return
  }

  try {
    const midiAccess = await navigator.requestMIDIAccess()
    updateConnectionFromAccess(midiAccess)
    midiAccess.onstatechange = () => updateConnectionFromAccess(midiAccess)
  } catch (error) {
    console.error('requestMIDIAccess() failed:', error)
    useAppStore.getState().setMidiConnection('disconnected', null)
  }
}
