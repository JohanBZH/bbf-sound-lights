import { ALL_PAD_IDS, type PadId } from './padId'

export type DeckMode = 'sampler' | 'loop' | 'hotcue' | 'effect'

export const DECK_MODES: DeckMode[] = ['sampler', 'loop', 'hotcue', 'effect']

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
