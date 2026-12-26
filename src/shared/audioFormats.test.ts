import { describe, expect, it } from 'vitest'
import { AUDIO_EXTENSIONS, audioMimeType } from './audioFormats'

describe('audioMimeType', () => {
  it.each([
    ['/music/song.mp3', 'audio/mpeg'],
    ['/music/take.wav', 'audio/wav'],
    ['/music/album.flac', 'audio/flac'],
    ['/music/loop.ogg', 'audio/ogg'],
    ['/music/SHOUTED.MP3', 'audio/mpeg'],
    ['C:\\Music\\song.final.v2.wav', 'audio/wav']
  ])('%s is %s', (filePath, type) => {
    expect(audioMimeType(filePath)).toBe(type)
  })

  it.each([
    '/music/notes.txt',
    '/music/no-extension',
    '/music/song.mp3.bak',
    '/folder.wav/readme',
    '',
    // Names every JavaScript object has: they are not formats.
    '/music/song.constructor',
    '/music/song.toString'
  ])('%s is not a format the app plays', (filePath) => {
    expect(audioMimeType(filePath)).toBeNull()
  })

  it('every extension the file dialog offers has a type', () => {
    expect(AUDIO_EXTENSIONS).toEqual(['wav', 'mp3', 'flac', 'ogg'])
    for (const extension of AUDIO_EXTENSIONS) {
      expect(audioMimeType(`/music/file.${extension}`)).toMatch(/^audio\//)
    }
  })
})
