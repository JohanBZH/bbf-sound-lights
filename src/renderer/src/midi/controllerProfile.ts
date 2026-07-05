import type { PadId } from '../../../shared/types/padId'
import type { Channel, EqBand, MidiLogicalEvent } from '../../../shared/types/midiEvents'

/**
 * Ground truth transcribed 2026-07-03 directly from
 * /usr/share/mixxx/controllers/Hercules DJ Control Instinct.midi.xml (Mixxx's shipped preset),
 * PLUS real-hardware findings for the deck 2 sample pads that Mixxx's own preset never fully
 * mapped (see below). Every target note in the original XML has duplicate 0x80/0x90 entries,
 * and two note pairs (0xa/0xb, 0x24/0x25) have Mixxx's own "key" binding swapped between the
 * two statuses -- irrelevant here, since we only use the raw (status, note) pair, never Mixxx's
 * group/key semantics.
 */
const NOTE_TO_PAD_ID: Record<number, PadId> = {
  0x5: 'deck1-sampler-1',
  0x6: 'deck1-sampler-2',
  0x7: 'deck1-sampler-3',
  0x8: 'deck1-sampler-4',
  0x9: 'deck1-loop-in',
  0xa: 'deck1-reloop-exit',
  0xb: 'deck1-loop-out',
  0xc: 'deck1-loop-halve',
  0xd: 'deck1-hotcue-1-activate',
  0xe: 'deck1-hotcue-2-activate',
  0xf: 'deck1-hotcue-1-clear',
  0x10: 'deck1-hotcue-2-clear',
  // Deck 1's Effect-mode pads (0x1-0x4): Mixxx maps these to EffectRack1_EffectUnit1-4 enable
  // toggles, structurally identical single-note momentary buttons to the hotcue/loop pads --
  // repurposed as 4 more independent sample-trigger pads, confirmed empirically 2026-07-03.
  0x1: 'deck1-effect-1',
  0x2: 'deck1-effect-2',
  0x3: 'deck1-effect-3',
  0x4: 'deck1-effect-4',
  // Deck 2's Sample-mode pads (0x1f-0x22): real hardware sends these as note-on only (velocity
  // 0 for release, no separate 0x80 status observed), confirmed empirically 2026-07-03 -- the
  // Mixxx XML only documents 0x1f (mapped there to the global Sampler2, inconsistent with
  // treating deck 2's pads as their own independent set); 0x20-0x22 aren't in the XML at all.
  // Treated as 4 new, independent deck2-owned sample pads per product decision, not aliased to
  // the existing deck1-sampler-* slots.
  0x1f: 'deck2-sampler-1',
  0x20: 'deck2-sampler-2',
  0x21: 'deck2-sampler-3',
  0x22: 'deck2-sampler-4',
  0x23: 'deck2-loop-in',
  0x24: 'deck2-reloop-exit',
  0x25: 'deck2-loop-out',
  0x26: 'deck2-loop-halve',
  0x27: 'deck2-hotcue-1-activate',
  0x28: 'deck2-hotcue-2-activate',
  0x29: 'deck2-hotcue-1-clear',
  0x2a: 'deck2-hotcue-2-clear',
  // Deck 2's Effect-mode pads (0x1b-0x1e): mirrors deck 1's Effect-mode pads above, mapped in
  // Mixxx to EffectRack1_EffectUnit1-4 enable for Channel2. Confirmed empirically 2026-07-03.
  0x1b: 'deck2-effect-1',
  0x1c: 'deck2-effect-2',
  0x1d: 'deck2-effect-3',
  0x1e: 'deck2-effect-4',
  // The 3 extra, always-visible sample pads per deck (positions 5-7, shared across every mode
  // tab, not gated by the hardware's mode/bank state like the pads above). Confirmed
  // empirically 2026-07-05; same note-on-only press/release behavior as the other pads.
  0x11: 'deck1-extra-1',
  0x12: 'deck1-extra-2',
  0x17: 'deck1-extra-3',
  0x2b: 'deck2-extra-1',
  0x2c: 'deck2-extra-2',
  0x31: 'deck2-extra-3'
}

// Reverse of NOTE_TO_PAD_ID -- generated from it, never hand-duplicated, so the input mapping
// and the LED-output mapping (Story 1.7) can never drift apart.
export const PAD_ID_TO_NOTE: Record<PadId, number> = Object.fromEntries(
  Object.entries(NOTE_TO_PAD_ID).map(([note, padId]) => [padId, Number(note)])
) as Record<PadId, number>

// Transport buttons (play/stop, track search prev/next), confirmed empirically 2026-07-05 by
// logging raw MIDI bytes against real hardware -- the Mixxx XML's 'play'/'back'/'fwd' keys for
// these exact notes matched what the hardware actually sends, unlike the deck2 sample pads
// above. Like the deck2 sample pads, these arrive as note-on only (velocity 0 for release, no
// separate 0x80 status observed).
type TransportAction =
  | { kind: 'playStop'; channel: Channel }
  | { kind: 'focusMove'; channel: Channel; delta: number }
  | { kind: 'focusFirst'; channel: Channel }
  | { kind: 'deckModeCycle'; deck: 1 | 2 }

const NOTE_TO_TRANSPORT: Record<number, TransportAction> = {
  0x16: { kind: 'playStop', channel: 1 },
  0x30: { kind: 'playStop', channel: 2 },
  0x13: { kind: 'focusMove', channel: 1, delta: -1 },
  0x14: { kind: 'focusMove', channel: 1, delta: 1 },
  0x2d: { kind: 'focusMove', channel: 2, delta: -1 },
  0x2e: { kind: 'focusMove', channel: 2, delta: 1 },
  // Mixxx's "cue_default" key (the Cue button) -- repurposed here as "focus the first track
  // of this deck's loaded queue", since a freshly loaded playlist has no focus and Play has
  // nothing to act on until something is focused. Confirmed empirically 2026-07-05.
  0x15: { kind: 'focusFirst', channel: 1 },
  0x2f: { kind: 'focusFirst', channel: 2 },
  // The Vinyl button (deck 1). Confirmed empirically 2026-07-05: deck 2's Mode button (its
  // physical counterpart) sends nothing capturable over MIDI at all -- likely HID-only on
  // this hardware -- so there is no entry for it here; deck 2's mode stays software-tabs-only.
  0x35: { kind: 'deckModeCycle', deck: 1 }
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

// Deck mode wheels -- relative encoders confirmed empirically 2026-07-05: value 0x7f means one
// tick forward, 0x1 means one tick backward, through DECK_MODE_WHEEL_ORDER. Deck 2's is its
// real, working hardware mode-switch control (deck 2's Mode button sends nothing at all, see
// midiEvents.ts). Deck 1 already has a working Vinyl button for this, but was asked for this
// wheel too, so both now offer it.
const CC_TO_DECK_MODE_WHEEL: Record<number, 1 | 2> = {
  0x34: 1,
  0x35: 2
}

const NOTE_ON = 0x90
const NOTE_OFF = 0x80
const CONTROL_CHANGE = 0xb0

export function parseMidiMessage(data: Uint8Array): MidiLogicalEvent | null {
  const messageType = data[0] & 0xf0
  const dataByte1 = data[1]
  const dataByte2 = data[2]

  if (messageType === NOTE_ON || messageType === NOTE_OFF) {
    // A note-on with velocity 0 is a note-off per the MIDI spec.
    const isPress = messageType === NOTE_ON && dataByte2 > 0

    const padId = NOTE_TO_PAD_ID[dataByte1]
    if (padId) {
      return isPress ? { type: 'padPressed', padId } : { type: 'padReleased', padId }
    }

    const transport = NOTE_TO_TRANSPORT[dataByte1]
    if (transport) {
      // Only the press matters for a momentary transport button -- unlike pads, there's no
      // "released" behavior to report (no held-note state to release).
      if (!isPress) {
        return null
      }
      if (transport.kind === 'playStop') {
        return { type: 'playStopPressed', channel: transport.channel }
      }
      if (transport.kind === 'focusMove') {
        return { type: 'queueFocusMoved', channel: transport.channel, delta: transport.delta }
      }
      if (transport.kind === 'focusFirst') {
        return { type: 'queueFocusFirstPressed', channel: transport.channel }
      }
      return { type: 'deckModeCyclePressed', deck: transport.deck }
    }

    return null
  }

  if (messageType === CONTROL_CHANGE) {
    const wheelDeck = CC_TO_DECK_MODE_WHEEL[dataByte1]
    if (wheelDeck) {
      // Only these two exact values were observed on real hardware -- anything else is
      // unexpected, so it's ignored rather than guessed at.
      if (dataByte2 === 0x7f) {
        return { type: 'deckModeWheelTurned', deck: wheelDeck, direction: 1 }
      }
      if (dataByte2 === 0x1) {
        return { type: 'deckModeWheelTurned', deck: wheelDeck, direction: -1 }
      }
      return null
    }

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
