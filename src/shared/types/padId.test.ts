import { describe, expect, it } from 'vitest'
import { ALL_PAD_IDS, getPadChannel } from './padId'

describe('getPadChannel', () => {
  it('maps every deck1-* pad to channel 1', () => {
    for (const padId of ALL_PAD_IDS.filter((id) => id.startsWith('deck1-'))) {
      expect(getPadChannel(padId)).toBe(1)
    }
  })

  it('maps every deck2-* pad to channel 2', () => {
    for (const padId of ALL_PAD_IDS.filter((id) => id.startsWith('deck2-'))) {
      expect(getPadChannel(padId)).toBe(2)
    }
  })

  it('covers all 32 pad ids with no unmapped entries', () => {
    expect(ALL_PAD_IDS.length).toBe(32)
    for (const padId of ALL_PAD_IDS) {
      expect([1, 2]).toContain(getPadChannel(padId))
    }
  })
})
