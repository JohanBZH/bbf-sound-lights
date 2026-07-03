import type { PadId } from '../../../shared/types/padId'
import type { Channel, EqBand, MidiLogicalEvent } from '../../../shared/types/midiEvents'

/**
 * Ground truth transcribed 2026-07-03 directly from
 * /usr/share/mixxx/controllers/Hercules DJ Control Instinct.midi.xml (Mixxx's shipped preset).
 * Every target note has duplicate 0x80/0x90 entries in that XML, and two note pairs (0xa/0xb,
 * 0x24/0x25) have Mixxx's own "key" binding swapped between the two statuses -- irrelevant here,
 * since we only use the raw (status, note) pair, never Mixxx's group/key semantics.
 */
const NOTE_TO_PAD_ID: Record<number, PadId> = {
  0x5: 'sampler-1',
  0x6: 'sampler-2',
  0x7: 'sampler-3',
  0x8: 'sampler-4',
  0x9: 'deck1-loop-in',
  0xa: 'deck1-reloop-exit',
  0xb: 'deck1-loop-out',
  0xc: 'deck1-loop-halve',
  0xd: 'deck1-hotcue-1-activate',
  0xe: 'deck1-hotcue-2-activate',
  0xf: 'deck1-hotcue-1-clear',
  0x10: 'deck1-hotcue-2-clear',
  0x23: 'deck2-loop-in',
  0x24: 'deck2-reloop-exit',
  0x25: 'deck2-loop-out',
  0x26: 'deck2-loop-halve',
  0x27: 'deck2-hotcue-1-activate',
  0x28: 'deck2-hotcue-2-activate',
  0x29: 'deck2-hotcue-1-clear',
  0x2a: 'deck2-hotcue-2-clear'
}

type CcControl =
  | { kind: 'volume'; channel: Channel }
  | { kind: 'eq'; channel: Channel; band: EqBand }
  | { kind: 'crossfader' }

const CC_TO_CONTROL: Record<number, CcControl> = {
  0x36: { kind: 'volume', channel: 1 },
  0x37: { kind: 'eq', channel: 1, band: 'high' },
  0x38: { kind: 'eq', channel: 1, band: 'mid' },
  0x39: { kind: 'eq', channel: 1, band: 'low' },
  0x3a: { kind: 'crossfader' },
  0x3b: { kind: 'volume', channel: 2 },
  0x3c: { kind: 'eq', channel: 2, band: 'high' },
  0x3d: { kind: 'eq', channel: 2, band: 'mid' },
  0x3e: { kind: 'eq', channel: 2, band: 'low' }
}

const NOTE_ON = 0x90
const NOTE_OFF = 0x80
const CONTROL_CHANGE = 0xb0

export function parseMidiMessage(data: Uint8Array): MidiLogicalEvent | null {
  const messageType = data[0] & 0xf0
  const dataByte1 = data[1]
  const dataByte2 = data[2]

  if (messageType === NOTE_ON || messageType === NOTE_OFF) {
    const padId = NOTE_TO_PAD_ID[dataByte1]
    if (!padId) {
      return null
    }
    // A note-on with velocity 0 is a note-off per the MIDI spec.
    const isPress = messageType === NOTE_ON && dataByte2 > 0
    return isPress ? { type: 'padPressed', padId } : { type: 'padReleased', padId }
  }

  if (messageType === CONTROL_CHANGE) {
    const control = CC_TO_CONTROL[dataByte1]
    if (!control) {
      return null
    }
    const value = dataByte2 / 127

    if (control.kind === 'volume') {
      return { type: 'channelVolumeChanged', channel: control.channel, value }
    }
    if (control.kind === 'eq') {
      return { type: 'eqChanged', channel: control.channel, band: control.band, value }
    }
    return { type: 'crossfaderChanged', value }
  }

  return null
}
