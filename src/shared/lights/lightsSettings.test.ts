import { describe, expect, it } from 'vitest'
import { DEFAULT_LIGHTS_SETTINGS, LIGHTS_HEIGHT_LIMITS } from '../types/lights'
import { normalizeLightsSettings, parseWledAddress, wledPageUrl } from './lightsSettings'

describe('parseWledAddress', () => {
  it('reads an address, on port 80 unless one is given', () => {
    expect(parseWledAddress('192.168.77.10')).toEqual({ host: '192.168.77.10', port: 80 })
    expect(parseWledAddress('127.0.0.1:8080')).toEqual({ host: '127.0.0.1', port: 8080 })
  })

  it('accepts what a browser shows in its address bar', () => {
    expect(parseWledAddress('  http://192.168.77.10/  ')).toEqual({
      host: '192.168.77.10',
      port: 80
    })
    expect(parseWledAddress('HTTP://192.168.77.10:81/settings/wifi?x=1#Colors')).toEqual({
      host: '192.168.77.10',
      port: 81
    })
  })

  it('drops leading zeros', () => {
    expect(parseWledAddress('192.168.077.010')?.host).toBe('192.168.77.10')
  })

  it('refuses what is not an address in numbers', () => {
    for (const text of [
      '',
      'wled.local',
      'wled-a1b2c3.local',
      '192.168.77',
      '192.168.77.256',
      '192.168.77.10.5',
      '192.168.77.10:0',
      '192.168.77.10:70000',
      '192.168.77.10:http',
      'user@192.168.77.10',
      '192.168.77.10 extra',
      'file:///etc/passwd',
      'javascript:alert(1)'
    ]) {
      expect(parseWledAddress(text), text).toBeNull()
    }
  })
})

describe('normalizeLightsSettings', () => {
  it('gives the defaults for missing or unusable input', () => {
    for (const raw of [null, undefined, 'nonsense', {}, { address: 12 }, { address: 'wled' }]) {
      expect(normalizeLightsSettings(raw)).toEqual(DEFAULT_LIGHTS_SETTINGS)
    }
    expect(DEFAULT_LIGHTS_SETTINGS.address).toBe('')
  })

  it('keeps an address in its plain form', () => {
    expect(normalizeLightsSettings({ address: ' http://192.168.77.10/ ' }).address).toBe(
      '192.168.77.10'
    )
    expect(normalizeLightsSettings({ address: '192.168.77.10:80' }).address).toBe('192.168.77.10')
    expect(normalizeLightsSettings({ address: '127.0.0.1:8080', other: true })).toEqual({
      address: '127.0.0.1:8080',
      height: DEFAULT_LIGHTS_SETTINGS.height
    })
  })

  it('keeps a height, as a whole number inside its limits', () => {
    expect(normalizeLightsSettings({ height: 512 }).height).toBe(512)
    expect(normalizeLightsSettings({ height: 511.6 }).height).toBe(512)
    expect(normalizeLightsSettings({ height: 3 }).height).toBe(LIGHTS_HEIGHT_LIMITS.min)
    expect(normalizeLightsSettings({ height: 1e9 }).height).toBe(LIGHTS_HEIGHT_LIMITS.max)
  })

  it('gives the default height for what is not a number', () => {
    for (const height of ['tall', null, NaN, Infinity, [500]]) {
      expect(normalizeLightsSettings({ height }).height).toBe(DEFAULT_LIGHTS_SETTINGS.height)
    }
  })

  it('judges each field by itself', () => {
    expect(normalizeLightsSettings({ address: 'wled.local', height: 600 })).toEqual({
      address: '',
      height: 600
    })
    expect(normalizeLightsSettings({ address: '192.168.77.10', height: 'tall' })).toEqual({
      address: '192.168.77.10',
      height: DEFAULT_LIGHTS_SETTINGS.height
    })
  })
})

describe('wledPageUrl', () => {
  it('is the root page of the device', () => {
    expect(wledPageUrl('192.168.77.10')).toBe('http://192.168.77.10/')
    expect(wledPageUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/')
  })
})
