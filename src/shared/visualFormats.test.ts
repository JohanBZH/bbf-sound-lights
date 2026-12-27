import { describe, it, expect } from 'vitest'
import { VISUAL_EXTENSIONS, visualKind, visualMimeType } from './visualFormats'

describe('visual formats', () => {
  it('tells pictures from videos by the extension, whatever its case', () => {
    expect(visualKind('/shows/Taverne.PNG')).toBe('image')
    expect(visualKind('/shows/feu.gif')).toBe('image')
    expect(visualKind('/shows/forêt.webm')).toBe('video')
    expect(visualKind('/shows/pluie.v2.mp4')).toBe('video')
  })

  it('announces each format with its type', () => {
    expect(visualMimeType('a.jpg')).toBe('image/jpeg')
    expect(visualMimeType('a.jpeg')).toBe('image/jpeg')
    expect(visualMimeType('a.gif')).toBe('image/gif')
    expect(visualMimeType('a.m4v')).toBe('video/mp4')
    expect(visualMimeType('a.webm')).toBe('video/webm')
  })

  it('knows nothing of other files, including names an object would answer for', () => {
    for (const name of ['notes.txt', 'track.mp3', 'clip.mov', 'noextension', 'a.constructor']) {
      expect(visualKind(name)).toBeNull()
      expect(visualMimeType(name)).toBeNull()
    }
  })

  it('offers the file dialog every extension it serves', () => {
    for (const extension of VISUAL_EXTENSIONS) {
      expect(visualMimeType(`file.${extension}`)).not.toBeNull()
    }
  })
})
