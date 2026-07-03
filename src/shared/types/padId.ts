export type PadId =
  | 'deck1-sampler-1'
  | 'deck1-sampler-2'
  | 'deck1-sampler-3'
  | 'deck1-sampler-4'
  | 'deck1-loop-in'
  | 'deck1-reloop-exit'
  | 'deck1-loop-out'
  | 'deck1-loop-halve'
  | 'deck1-hotcue-1-activate'
  | 'deck1-hotcue-2-activate'
  | 'deck1-hotcue-1-clear'
  | 'deck1-hotcue-2-clear'
  | 'deck1-effect-1'
  | 'deck1-effect-2'
  | 'deck1-effect-3'
  | 'deck1-effect-4'
  | 'deck2-sampler-1'
  | 'deck2-sampler-2'
  | 'deck2-sampler-3'
  | 'deck2-sampler-4'
  | 'deck2-loop-in'
  | 'deck2-reloop-exit'
  | 'deck2-loop-out'
  | 'deck2-loop-halve'
  | 'deck2-hotcue-1-activate'
  | 'deck2-hotcue-2-activate'
  | 'deck2-hotcue-1-clear'
  | 'deck2-hotcue-2-clear'
  | 'deck2-effect-1'
  | 'deck2-effect-2'
  | 'deck2-effect-3'
  | 'deck2-effect-4'

export const ALL_PAD_IDS: PadId[] = [
  'deck1-sampler-1',
  'deck1-sampler-2',
  'deck1-sampler-3',
  'deck1-sampler-4',
  'deck1-loop-in',
  'deck1-reloop-exit',
  'deck1-loop-out',
  'deck1-loop-halve',
  'deck1-hotcue-1-activate',
  'deck1-hotcue-2-activate',
  'deck1-hotcue-1-clear',
  'deck1-hotcue-2-clear',
  'deck1-effect-1',
  'deck1-effect-2',
  'deck1-effect-3',
  'deck1-effect-4',
  'deck2-sampler-1',
  'deck2-sampler-2',
  'deck2-sampler-3',
  'deck2-sampler-4',
  'deck2-loop-in',
  'deck2-reloop-exit',
  'deck2-loop-out',
  'deck2-loop-halve',
  'deck2-hotcue-1-activate',
  'deck2-hotcue-2-activate',
  'deck2-hotcue-1-clear',
  'deck2-hotcue-2-clear',
  'deck2-effect-1',
  'deck2-effect-2',
  'deck2-effect-3',
  'deck2-effect-4'
]

export const getPadChannel = (padId: PadId): 1 | 2 => (padId.startsWith('deck1-') ? 1 : 2)
