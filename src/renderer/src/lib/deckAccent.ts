import type { Channel } from '../../../shared/types/midiEvents'

export interface DeckAccent {
  textClass: string
  borderClass: string
  outlineClass: string
  buttonClass: string
}

// Deck A (channel 1) is orange/primary, Deck B (channel 2) is purple/tertiary -- this
// identity-based coloring (not mode-based) is used everywhere a deck/channel needs to be
// visually distinguishable: pads, the playlist queue panel, and the playlist library's
// per-deck load buttons.
export function deckAccent(channel: Channel): DeckAccent {
  return channel === 1
    ? {
        textClass: 'text-primary',
        borderClass: 'border-primary',
        outlineClass: 'border-primary/40 text-primary',
        buttonClass: 'bg-primary hover:bg-primary/90'
      }
    : {
        textClass: 'text-tertiary',
        borderClass: 'border-tertiary',
        outlineClass: 'border-tertiary/40 text-tertiary',
        buttonClass: 'bg-tertiary hover:bg-tertiary/90'
      }
}
