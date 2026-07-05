import { useAppStore } from '../store/appStore'
import { parseMidiMessage } from './controllerProfile'
import { setLedOutput } from './ledScheduler'
import type { MidiLogicalEvent } from '../../../shared/types/midiEvents'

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

function dispatchLogicalEvent(event: MidiLogicalEvent): void {
  const store = useAppStore.getState()
  switch (event.type) {
    case 'padPressed':
      store.padPressed(event.padId)
      break
    case 'padReleased':
      store.padReleased(event.padId)
      break
    case 'channelVolumeChanged':
      store.setChannelVolume(event.channel, event.value)
      break
    case 'eqChanged':
      store.setEq(event.channel, event.band, event.value)
      break
    case 'crossfaderChanged':
      store.setCrossfader(event.value)
      break
    case 'playStopPressed':
      store.togglePlayStop(event.channel)
      break
    case 'queueFocusMoved':
      store.moveQueueFocus(event.channel, event.delta)
      break
    case 'queueFocusFirstPressed':
      store.focusFirstQueueTrack(event.channel)
      break
    case 'deckModeCyclePressed':
      store.cycleDeckMode(event.deck)
      break
    case 'deckModeWheelTurned':
      store.turnDeckModeWheel(event.deck, event.direction)
      break
  }
}

let attachedInput: MIDIInput | null = null

function attachMessageHandler(input: MIDIInput | undefined): void {
  if (attachedInput && attachedInput !== input) {
    attachedInput.onmidimessage = null
  }
  attachedInput = input ?? null

  if (input) {
    input.onmidimessage = (event) => {
      if (!event.data) {
        return
      }
      // Uncomment to capture raw bytes for a not-yet-mapped hardware button/knob: run
      // `npm run dev`, watch the console, press/turn the control on real hardware, then
      // transcribe the logged (status, data1, data2) triple into controllerProfile.ts.
      // Left commented out by default -- every mixer/EQ move fires continuously, so leaving
      // this active in normal use floods the console.
      // console.log(
      //   '[midi raw]',
      //   Array.from(event.data)
      //     .map((byte) => `0x${byte.toString(16)}`)
      //     .join(' ')
      // )
      const parsed = parseMidiMessage(event.data)
      if (parsed) {
        dispatchLogicalEvent(parsed)
      }
    }
  }
}

function updateConnectionFromAccess(midiAccess: MIDIAccess): void {
  const inputs = Array.from(midiAccess.inputs.values())
  const matched = findHerculesPort(inputs)

  attachMessageHandler(matched)
  useAppStore
    .getState()
    .setMidiConnection(matched ? 'connected' : 'disconnected', matched?.name ?? null)

  const outputs = Array.from(midiAccess.outputs.values())
  const matchedOutput = findHerculesPort(outputs)
  setLedOutput(matchedOutput ?? null)
}

export async function initMidiConnection(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) {
    useAppStore.getState().setMidiConnection('disconnected', null)
    return
  }

  try {
    // sysex: true -- the main process already grants the `midiSysex` permission
    // (registerMidiPermissionHandlers in main/index.ts), but this call defaulted to
    // requesting only standard channel messages, meaning any SysEx message (e.g. from a
    // button that turned out to send a manufacturer-specific message rather than a plain
    // note/CC) would be silently filtered out before ever reaching onmidimessage.
    const midiAccess = await navigator.requestMIDIAccess({ sysex: true })
    updateConnectionFromAccess(midiAccess)
    midiAccess.onstatechange = () => updateConnectionFromAccess(midiAccess)
  } catch (error) {
    console.error('requestMIDIAccess() failed:', error)
    useAppStore.getState().setMidiConnection('disconnected', null)
  }
}
