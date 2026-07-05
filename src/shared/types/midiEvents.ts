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

export type MidiLogicalEvent =
  | PadPressedEvent
  | PadReleasedEvent
  | ChannelVolumeChangedEvent
  | EqChangedEvent
  | CrossfaderChangedEvent
  | PlayStopPressedEvent
  | QueueFocusMovedEvent
