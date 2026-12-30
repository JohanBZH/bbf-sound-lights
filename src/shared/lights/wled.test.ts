import { describe, expect, it } from 'vitest'
import { parseWledInfo } from './wled'

describe('parseWledInfo', () => {
  // Cut down from a real answer; WLED sends many more fields.
  const INFO = {
    ver: '16.1.0',
    name: 'Scène',
    leds: { count: 4, pwr: 0, fps: 42 },
    wifi: { bssid: 'AA:BB:CC:DD:EE:FF', signal: 78, channel: 6 },
    arch: 'esp32'
  }

  it('keeps what the app shows', () => {
    expect(parseWledInfo(INFO)).toEqual({
      version: '16.1.0',
      name: 'Scène',
      signal: 78
    })
  })

  it('does without the optional parts', () => {
    expect(parseWledInfo({ ver: '16.1.0', leds: { count: 30 } })).toEqual({
      version: '16.1.0',
      name: '',
      signal: null
    })
  })

  it('refuses an answer that is not WLED', () => {
    expect(parseWledInfo(null)).toBeNull()
    expect(parseWledInfo('<html>TP-Link</html>')).toBeNull()
    expect(parseWledInfo({ name: 'something else' })).toBeNull()
    expect(parseWledInfo({ ver: '16.1.0' })).toBeNull()
    expect(parseWledInfo({ ver: '16.1.0', leds: { count: 'four' } })).toBeNull()
  })
})
