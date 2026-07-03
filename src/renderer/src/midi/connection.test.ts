import { describe, expect, it } from 'vitest'
import { findHerculesPort } from './connection'

describe('findHerculesPort', () => {
  it('matches a port whose name contains "DJControl Instinct" (case-insensitive)', () => {
    const ports = [{ name: 'Midi Through Port-0' }, { name: 'Hercules DJControl Instinct' }]

    expect(findHerculesPort(ports)).toBe(ports[1])
  })

  it('matches regardless of case', () => {
    const ports = [{ name: 'hercules djcontrol instinct' }]

    expect(findHerculesPort(ports)).toBe(ports[0])
  })

  it('returns undefined when no port matches', () => {
    const ports = [{ name: 'Midi Through Port-0' }, { name: 'USB MIDI Interface' }]

    expect(findHerculesPort(ports)).toBeUndefined()
  })

  it('returns undefined for an empty port list', () => {
    expect(findHerculesPort([])).toBeUndefined()
  })

  it('skips a port with a null name without throwing', () => {
    const ports = [{ name: null }, { name: 'Hercules DJControl Instinct' }]

    expect(findHerculesPort(ports)).toBe(ports[1])
  })
})
