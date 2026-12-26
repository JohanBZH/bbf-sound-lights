import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { MEDIA_SCHEME, filePathFromMediaUrl, mediaUrlForPath } from './mediaUrl'

describe('media URLs', () => {
  it.each([
    '/music/song.mp3',
    '/music/with spaces/and accents é à ü.flac',
    // Characters that mean something in a URL.
    '/music/track #1.mp3',
    '/music/who? me.mp3',
    '/music/100% live.mp3',
    '/music/a+b & c=d.mp3',
    '/music/../elsewhere/song.mp3',
    '/music//double/slash.mp3',
    '/music/%41%2F literal percent codes.mp3',
    'C:\\Users\\dj\\Music\\set 2026.wav',
    '\\\\nas\\share\\music\\song.ogg',
    '/music/日本語/曲.mp3',
    '/music/emoji 🎧.mp3'
  ])('%s comes back exactly as it went in', (filePath) => {
    expect(filePathFromMediaUrl(mediaUrlForPath(filePath))).toBe(filePath)
  })

  it('a media URL is in the app scheme', () => {
    expect(mediaUrlForPath('/music/song.mp3')).toBe('bbf-media://track/?path=%2Fmusic%2Fsong.mp3')
  })

  it.each([
    'file:///music/song.mp3',
    'https://example.com/?path=%2Fetc%2Fpasswd',
    'bbf-media://track/',
    'bbf-media://track/?path=',
    'bbf-media://track/?other=%2Fmusic%2Fsong.mp3',
    'not a url',
    ''
  ])('%s designates no file', (url) => {
    expect(filePathFromMediaUrl(url)).toBeNull()
  })
})

// The page's Content-Security-Policy lists by name what it may load from. The scheme is
// written there by hand, in HTML: this is what notices if it is renamed in one place only.
describe('the page security policy', () => {
  const html = readFileSync(join(__dirname, '../renderer/index.html'), 'utf8')
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? ''
  const directive = (name: string): string[] =>
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .find(([first]) => first === name)
      ?.slice(1) ?? []

  it('lets an audio element load from the media scheme', () => {
    expect(directive('media-src')).toContain(`${MEDIA_SCHEME}:`)
  })

  it('lets the page ask the media scheme why a file failed', () => {
    expect(directive('connect-src')).toEqual(["'self'", `${MEDIA_SCHEME}:`])
  })

  it('no longer allows blob: media, which nothing uses any more', () => {
    expect(directive('media-src')).not.toContain('blob:')
  })
})
