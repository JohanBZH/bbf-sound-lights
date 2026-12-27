import { ALL_PAD_IDS, type PadId } from './padId'

export type DeckMode = 'sampler' | 'loop' | 'hotcue' | 'effect'

// Matches the mode wheel's own physical cycle order (confirmed empirically 2026-07-05 by
// turning it): Loop -> Effect -> Sampler -> Hotcue -> (back to Loop). Both the on-screen tab
// order and every hardware cycle control (Vinyl, both wheels) share this single order.
export const DECK_MODES: DeckMode[] = ['loop', 'effect', 'sampler', 'hotcue']

// The bank the controller is in when it powers up, and the only one whose pads the screen
// shows (see PadGrid.tsx). The store starts from it too: the LED scheduler lights the pads of
// the store's current mode, and starting anywhere else lit a bank whose pads cannot be seen
// or assigned while leaving the visible, assigned pads dark.
export const INITIAL_DECK_MODE: DeckMode = 'loop'

export const DECK_MODE_LABEL: Record<DeckMode, string> = {
  sampler: 'Sampler',
  loop: 'Loop',
  hotcue: 'Hotcue',
  effect: 'Effect'
}

// A 4th accent color (--color-quaternary) was added to main.css's @theme block alongside the
// existing primary/secondary/tertiary tokens specifically so each of the 4 deck modes maps to
// its own visually distinct hue for the hidden-tab indicator dot (see PadGrid.tsx).
export const DECK_MODE_COLOR: Record<DeckMode, string> = {
  sampler: 'bg-primary',
  loop: 'bg-secondary',
  hotcue: 'bg-tertiary',
  effect: 'bg-quaternary'
}

// Same 4 colors as DECK_MODE_COLOR, as a border-* utility instead of bg-* -- used by the deck
// panel's own border AND every pad tile's border within it, so the whole deck (outline +
// every button) follows its active mode tab, not a fixed color.
export const DECK_MODE_BORDER_COLOR: Record<DeckMode, string> = {
  sampler: 'border-primary',
  loop: 'border-secondary',
  hotcue: 'border-tertiary',
  effect: 'border-quaternary'
}

// Same 4 colors again, as a text-* utility -- used for the "Deck 1"/"Deck 2" title so it also
// reads as belonging to the active mode.
export const DECK_MODE_TEXT_COLOR: Record<DeckMode, string> = {
  sampler: 'text-primary',
  loop: 'text-secondary',
  hotcue: 'text-tertiary',
  effect: 'text-quaternary'
}

// The raw CSS custom property backing each mode's color -- used (not as a Tailwind utility) to
// mix a very light tint of the active mode's color into the deck panel's normal background via
// color-mix(), so the whole panel reads as "which tab am I on" at a glance without losing the
// panel's normal dark card backdrop.
export const DECK_MODE_CSS_VARIABLE: Record<DeckMode, string> = {
  sampler: '--color-primary',
  loop: '--color-secondary',
  hotcue: '--color-tertiary',
  effect: '--color-quaternary'
}

export const isSamplerPad = (id: PadId): boolean => id.includes('-sampler-')
export const isLoopPad = (id: PadId): boolean => id.includes('-loop-') || id.includes('-reloop-')
export const isHotcuePad = (id: PadId): boolean => id.includes('-hotcue-')
export const isEffectPad = (id: PadId): boolean => id.includes('-effect-')

export const PAD_ID_FILTERS: Record<DeckMode, (id: PadId) => boolean> = {
  sampler: isSamplerPad,
  loop: isLoopPad,
  hotcue: isHotcuePad,
  effect: isEffectPad
}

/**
 * The 4 pad ids for one deck's given mode, in a fixed order that defines "position" (index
 * 0-3) for that group -- used both to render a deck's currently-visible group of pads and to
 * compare "same position" across hidden groups for the hidden-tab playing indicator.
 */
export function padIdsForDeckMode(deckNumber: 1 | 2, mode: DeckMode): PadId[] {
  const prefix = `deck${deckNumber}-`
  return ALL_PAD_IDS.filter((id) => id.startsWith(prefix) && PAD_ID_FILTERS[mode](id))
}
