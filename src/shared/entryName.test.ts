import { describe, expect, it } from 'vitest'
import { MAX_ENTRY_NAME_LENGTH, entryNameError, isSafeFileStem } from './entryName'

describe('isSafeFileStem', () => {
  it('accepts ordinary names, including ones an older version could have saved', () => {
    expect(isSafeFileStem('Saturday night')).toBe(true)
    expect(isSafeFileStem('Soirée: été 2026')).toBe(true)
    expect(isSafeFileStem('.hidden')).toBe(true)
  })

  it('refuses anything that could leave the directory', () => {
    expect(isSafeFileStem('')).toBe(false)
    expect(isSafeFileStem('.')).toBe(false)
    expect(isSafeFileStem('..')).toBe(false)
    expect(isSafeFileStem('../escaped')).toBe(false)
    expect(isSafeFileStem('AC/DC night')).toBe(false)
    expect(isSafeFileStem('a\\b')).toBe(false)
    expect(isSafeFileStem('a\u0000b')).toBe(false)
  })
})

describe('entryNameError', () => {
  it('accepts a normal name with spaces, accents and punctuation', () => {
    expect(entryNameError('Soirée du 14 juillet - set 2')).toBeNull()
    expect(entryNameError("Rock'n'roll (v2)")).toBeNull()
  })

  it('explains each refusal in words meant for the Save dialog', () => {
    expect(entryNameError('')).toMatch(/enter a name/i)
    expect(entryNameError('   ')).toMatch(/enter a name/i)
    expect(entryNameError(' padded ')).toMatch(/space/i)
    expect(entryNameError('AC/DC night')).toMatch(/cannot contain/i)
    expect(entryNameError('a:b')).toMatch(/cannot contain/i)
    expect(entryNameError('../escaped')).toMatch(/cannot contain/i)
    expect(entryNameError('.hidden')).toMatch(/dot/i)
    expect(entryNameError('trailing.')).toMatch(/dot/i)
    expect(entryNameError('NUL')).toMatch(/reserved/i)
    expect(entryNameError('x'.repeat(MAX_ENTRY_NAME_LENGTH + 1))).toMatch(/at most/i)
  })

  it('every name it accepts is also a safe file stem', () => {
    for (const name of ['a', 'Saturday night', 'été', 'x'.repeat(MAX_ENTRY_NAME_LENGTH)]) {
      expect(entryNameError(name)).toBeNull()
      expect(isSafeFileStem(name)).toBe(true)
    }
  })
})
