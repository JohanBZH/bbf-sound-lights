import { describe, expect, it } from 'vitest'
import { ALL_PAD_IDS } from './padId'
import {
  DECK_MODES,
  DECK_MODE_COLOR,
  DECK_MODE_LABEL,
  PAD_ID_FILTERS,
  isSamplerPad,
  isLoopPad,
  isHotcuePad,
  isEffectPad,
  padIdsForDeckMode
} from './deckMode'

describe('pad id predicates', () => {
  it('isSamplerPad matches only sampler pads', () => {
    expect(isSamplerPad('deck1-sampler-1')).toBe(true)
    expect(isSamplerPad('deck2-sampler-3')).toBe(true)
    expect(isSamplerPad('deck1-loop-in')).toBe(false)
  })

  it('isLoopPad matches loop and reloop pads', () => {
    expect(isLoopPad('deck1-loop-in')).toBe(true)
    expect(isLoopPad('deck1-reloop-exit')).toBe(true)
    expect(isLoopPad('deck1-loop-out')).toBe(true)
    expect(isLoopPad('deck1-loop-halve')).toBe(true)
    expect(isLoopPad('deck1-sampler-1')).toBe(false)
  })

  it('isHotcuePad matches only hotcue pads', () => {
    expect(isHotcuePad('deck1-hotcue-1-activate')).toBe(true)
    expect(isHotcuePad('deck1-hotcue-2-clear')).toBe(true)
    expect(isHotcuePad('deck1-effect-1')).toBe(false)
  })

  it('isEffectPad matches only effect pads', () => {
    expect(isEffectPad('deck1-effect-1')).toBe(true)
    expect(isEffectPad('deck1-effect-4')).toBe(true)
    expect(isEffectPad('deck1-hotcue-1-activate')).toBe(false)
  })

  it('every mode-gated pad id matches exactly one of the four predicates; extra pads match none', () => {
    for (const padId of ALL_PAD_IDS) {
      const matches = [isSamplerPad, isLoopPad, isHotcuePad, isEffectPad].filter((predicate) =>
        predicate(padId)
      )
      const isExtraPad = padId.includes('-extra-')
      expect(matches.length).toBe(isExtraPad ? 0 : 1)
    }
  })
})

describe('DECK_MODES', () => {
  it('lists all four modes exactly once', () => {
    expect(DECK_MODES).toEqual(expect.arrayContaining(['sampler', 'loop', 'hotcue', 'effect']))
    expect(DECK_MODES.length).toBe(4)
  })
})

describe('DECK_MODE_LABEL', () => {
  it('has a human-readable label for every mode', () => {
    for (const mode of DECK_MODES) {
      expect(typeof DECK_MODE_LABEL[mode]).toBe('string')
      expect(DECK_MODE_LABEL[mode].length).toBeGreaterThan(0)
    }
  })
})

describe('DECK_MODE_COLOR', () => {
  it('maps every mode to a distinct color token', () => {
    const colors = DECK_MODES.map((mode) => DECK_MODE_COLOR[mode])
    expect(new Set(colors).size).toBe(4)
  })
})

describe('PAD_ID_FILTERS', () => {
  it('has an entry per mode matching the corresponding predicate', () => {
    expect(PAD_ID_FILTERS.sampler('deck1-sampler-1')).toBe(true)
    expect(PAD_ID_FILTERS.loop('deck1-loop-in')).toBe(true)
    expect(PAD_ID_FILTERS.hotcue('deck1-hotcue-1-activate')).toBe(true)
    expect(PAD_ID_FILTERS.effect('deck1-effect-1')).toBe(true)
    expect(PAD_ID_FILTERS.sampler('deck1-loop-in')).toBe(false)
  })
})

describe('padIdsForDeckMode', () => {
  it('returns exactly the 4 deck1 sampler pads in a fixed order', () => {
    expect(padIdsForDeckMode(1, 'sampler')).toEqual([
      'deck1-sampler-1',
      'deck1-sampler-2',
      'deck1-sampler-3',
      'deck1-sampler-4'
    ])
  })

  it('returns exactly the 4 deck2 loop pads in a fixed order', () => {
    expect(padIdsForDeckMode(2, 'loop')).toEqual([
      'deck2-loop-in',
      'deck2-reloop-exit',
      'deck2-loop-out',
      'deck2-loop-halve'
    ])
  })

  it('never mixes pads from the other deck', () => {
    for (const padId of padIdsForDeckMode(1, 'effect')) {
      expect(padId.startsWith('deck1-')).toBe(true)
    }
  })
})
