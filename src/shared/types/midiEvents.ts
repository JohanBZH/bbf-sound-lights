import type { PadId } from './padId'

export type Channel = 1 | 2
export type EqBand = 'high' | 'mid' | 'low'

export interface PadPressedEvent {
  type: 'padPressed'
  padId: PadId
}

export interface PadReleasedEvent {
  type: 'padReleased'
  padId: PadId
}

export interface ChannelVolumeChangedEvent {
  type: 'channelVolumeChanged'
  channel: Channel
  value: number
}

export interface EqChangedEvent {
  type: 'eqChanged'
  channel: Channel
  band: EqBand
  value: number
}

export interface CrossfaderChangedEvent {
  type: 'crossfaderChanged'
  value: number
}

export interface PlayStopPressedEvent {
  type: 'playStopPressed'
  channel: Channel
}

export interface QueueFocusMovedEvent {
  type: 'queueFocusMoved'
  channel: Channel
  delta: number
}

export interface QueueFocusFirstPressedEvent {
  type: 'queueFocusFirstPressed'
  channel: Channel
}

// Deck 1's Vinyl button -- a plain momentary press/release, so this advances to the next mode
// rather than jumping to a specific one (there's no per-mode distinct byte to jump to). Deck
// 2's physical "Mode" button sends nothing capturable over MIDI at all, even with sysex
// requested (confirmed empirically 2026-07-05) -- it's a local/firmware-only behavior with no
// host-visible signal, so it's covered instead by DeckModeWheelTurnedEvent below, on a
// different (working) hardware control.
export interface DeckModeCyclePressedEvent {
  type: 'deckModeCyclePressed'
  deck: 1 | 2
}

// A relative-encoder ("wheel") control confirmed empirically 2026-07-05, one per deck (CC
// 0x34 for deck 1, CC 0x35 for deck 2) -- turning it one way steps forward through
// DECK_MODE_WHEEL_ORDER, the other way steps backward. This is deck 2's real, working
// hardware mode-switch control (its Mode button doesn't work at all -- see above).
export interface DeckModeWheelTurnedEvent {
  type: 'deckModeWheelTurned'
  deck: 1 | 2
  direction: 1 | -1
}

export type MidiLogicalEvent =
  | PadPressedEvent
  | PadReleasedEvent
  | ChannelVolumeChangedEvent
  | EqChangedEvent
  | CrossfaderChangedEvent
  | PlayStopPressedEvent
  | QueueFocusMovedEvent
  | QueueFocusFirstPressedEvent
  | DeckModeCyclePressedEvent
  | DeckModeWheelTurnedEvent
