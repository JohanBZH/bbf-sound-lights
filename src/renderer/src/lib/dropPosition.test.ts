import { describe, expect, it } from 'vitest'
import { indexAfterMove, insertionIndex } from './dropPosition'

describe('insertionIndex', () => {
  const row = { top: 100, height: 20 } // occupies 100..120, middle at 110

  it('is the gap above the row while the pointer is in its top half', () => {
    expect(insertionIndex(3, 100, row)).toBe(3)
    expect(insertionIndex(3, 109, row)).toBe(3)
  })

  it('is the gap below the row from its middle down', () => {
    expect(insertionIndex(3, 110, row)).toBe(4)
    expect(insertionIndex(3, 119, row)).toBe(4)
  })

  it('reaches both ends of the list: before the first row, after the last', () => {
    expect(insertionIndex(0, 101, row)).toBe(0)
    expect(insertionIndex(4, 119, row)).toBe(5) // a list of 5: index 5 is the end
  })
})

describe('indexAfterMove', () => {
  // [a b c d], moving one track into each gap 0..4 and checking where it ends up.
  const move = (fromIndex: number, insertAt: number): string => {
    const list = ['a', 'b', 'c', 'd']
    const [moved] = list.splice(fromIndex, 1)
    list.splice(indexAfterMove(fromIndex, insertAt), 0, moved)
    return list.join('')
  }

  it('moves a track down into the gap pointed at', () => {
    expect(move(0, 2)).toBe('bacd')
    expect(move(0, 4)).toBe('bcda')
  })

  it('moves a track up into the gap pointed at', () => {
    expect(move(3, 0)).toBe('dabc')
    expect(move(2, 1)).toBe('acbd')
  })

  it('leaves the track where it is when dropped into either gap next to it', () => {
    expect(move(1, 1)).toBe('abcd')
    expect(move(1, 2)).toBe('abcd')
  })
})
