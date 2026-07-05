import { describe, expect, it } from 'vitest'
import { trackName } from './trackName'

describe('trackName', () => {
  it('strips the directory and extension', () => {
    expect(trackName('/music/kick.wav')).toBe('kick')
  })

  it('returns the whole filename when there is no extension', () => {
    expect(trackName('/music/kick')).toBe('kick')
  })

  it('returns the input unchanged when there is no directory separator', () => {
    expect(trackName('kick.wav')).toBe('kick')
  })
})
