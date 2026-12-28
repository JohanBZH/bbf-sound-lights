import { describe, expect, it } from 'vitest'
import type { Rgb } from '../types/lights'
import { WLED_DRGB_MAX_LEDS, WLED_HOLD_FOREVER, encodeDrgb, parseWledInfo } from './wled'

describe('encodeDrgb', () => {
  it('writes the layout, the hold time, then one triplet per LED in order', () => {
    const packet = encodeDrgb(
      [
        [255, 80, 0],
        [0, 0, 255]
      ],
      2
    )
    expect([...packet]).toEqual([2, 2, 255, 80, 0, 0, 0, 255])
  })

  it('is fourteen bytes for four LEDs', () => {
    expect(encodeDrgb(new Array<Rgb>(4).fill([1, 2, 3]), 2)).toHaveLength(14)
  })

  it('gives a header alone for no colours', () => {
    expect([...encodeDrgb([], 2)]).toEqual([2, 2])
  })

  it('rounds colour parts and brings them inside 0 to 255', () => {
    const packet = encodeDrgb([[300, -4, 127.6]], 2)
    expect([...packet.slice(2)]).toEqual([255, 0, 128])
  })

  it('counts a part that is not a number as 0', () => {
    const packet = encodeDrgb([[NaN, undefined as unknown as number, 9]], 2)
    expect([...packet.slice(2)]).toEqual([0, 0, 9])
  })

  it('keeps the hold time between 1 second and "forever"', () => {
    expect(encodeDrgb([], 0)[1]).toBe(1)
    expect(encodeDrgb([], -3)[1]).toBe(1)
    expect(encodeDrgb([], NaN)[1]).toBe(1)
    expect(encodeDrgb([], 9999)[1]).toBe(WLED_HOLD_FOREVER)
  })

  it('leaves out colours past what one datagram can carry', () => {
    const packet = encodeDrgb(new Array<Rgb>(WLED_DRGB_MAX_LEDS + 10).fill([1, 1, 1]), 2)
    expect(packet).toHaveLength(2 + WLED_DRGB_MAX_LEDS * 3)
    expect(packet.length).toBeLessThanOrEqual(1472)
  })
})

describe('parseWledInfo', () => {
  // Cut down from a real answer; WLED sends many more fields.
  const INFO = {
    ver: '16.1.0',
    name: 'Scène',
    leds: { count: 4, pwr: 0, fps: 42 },
    live: false,
    wifi: { bssid: 'AA:BB:CC:DD:EE:FF', signal: 78, channel: 6 },
    arch: 'esp32'
  }

  it('keeps what the app shows', () => {
    expect(parseWledInfo(INFO)).toEqual({
      version: '16.1.0',
      name: 'Scène',
      ledCount: 4,
      signal: 78,
      live: false
    })
  })

  it('reports realtime mode', () => {
    expect(parseWledInfo({ ...INFO, live: true })?.live).toBe(true)
  })

  it('does without the optional parts', () => {
    expect(parseWledInfo({ ver: '16.1.0', leds: { count: 30 } })).toEqual({
      version: '16.1.0',
      name: '',
      ledCount: 30,
      signal: null,
      live: false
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
