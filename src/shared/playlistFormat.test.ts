import { describe, expect, it } from 'vitest'
import {
  clearSavedPlayed,
  normalizePlaylist,
  setSavedTrackNote,
  setSavedTrackPlayed
} from './playlistFormat'

describe('normalizePlaylist', () => {
  it('gives every entry an id and reports that the file should be written back', () => {
    const { playlist, migrated } = normalizePlaylist({
      tracks: [{ filePath: '/a.mp3' }, { filePath: '/b.mp3', note: 'opener' }]
    })

    expect(migrated).toBe(true)
    expect(playlist.tracks).toMatchObject([
      { filePath: '/a.mp3' },
      { filePath: '/b.mp3', note: 'opener' }
    ])
    const ids = playlist.tracks.map((track) => track.id)
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true)
    expect(new Set(ids).size).toBe(2)
  })

  it('keeps existing ids and reports nothing to write back', () => {
    const input = {
      tracks: [
        { id: 'x1', filePath: '/a.mp3' },
        { id: 'x2', filePath: '/b.mp3' }
      ]
    }

    expect(normalizePlaylist(input)).toEqual({ playlist: input, migrated: false })
  })

  it('replaces a duplicated id so every entry can be addressed on its own', () => {
    const { playlist, migrated } = normalizePlaylist({
      tracks: [
        { id: 'same', filePath: '/a.mp3' },
        { id: 'same', filePath: '/b.mp3' }
      ]
    })

    expect(migrated).toBe(true)
    expect(playlist.tracks[0].id).toBe('same')
    expect(playlist.tracks[1].id).not.toBe('same')
  })

  it('drops entries without a usable file path, and empty notes', () => {
    const { playlist } = normalizePlaylist({
      tracks: [
        null,
        'x',
        {},
        { filePath: 42 },
        { filePath: '' },
        { id: 'k', filePath: '/a.mp3', note: '' }
      ]
    })

    expect(playlist.tracks).toEqual([{ id: 'k', filePath: '/a.mp3' }])
  })

  it('throws when the content is not a playlist at all', () => {
    expect(() => normalizePlaylist(null)).toThrow()
    expect(() => normalizePlaylist([])).toThrow()
    expect(() => normalizePlaylist({})).toThrow()
    expect(() => normalizePlaylist({ tracks: 'nope' })).toThrow()
  })
})

const saved = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, filePath: `/${id}.mp3` }))

describe('setSavedTrackNote', () => {
  it('sets the note of the addressed entry only', () => {
    expect(setSavedTrackNote(saved, 'b', 'after the speech')).toEqual([
      saved[0],
      { id: 'b', filePath: '/b.mp3', note: 'after the speech' },
      saved[2],
      saved[3],
      saved[4]
    ])
  })

  it('clears the note with an empty string, removing the field', () => {
    const withNote = [{ id: 'a', filePath: '/a.mp3', note: 'old' }]
    expect(setSavedTrackNote(withNote, 'a', '')).toEqual([{ id: 'a', filePath: '/a.mp3' }])
  })

  it('returns null when the entry is not saved or the note is already that value', () => {
    expect(setSavedTrackNote(saved, 'unsaved-track', 'x')).toBeNull()
    expect(setSavedTrackNote(saved, 'a', '')).toBeNull()
    expect(setSavedTrackNote([{ id: 'a', filePath: '/a.mp3', note: 'n' }], 'a', 'n')).toBeNull()
  })
})

describe('the "played" mark', () => {
  it('is kept by normalizePlaylist only when it is exactly true', () => {
    const { playlist } = normalizePlaylist({
      tracks: [
        { id: 'a', filePath: '/a.mp3', played: true },
        { id: 'b', filePath: '/b.mp3', played: false },
        { id: 'c', filePath: '/c.mp3', played: 'yes' },
        { id: 'd', filePath: '/d.mp3' }
      ]
    })
    expect(playlist.tracks).toEqual([
      { id: 'a', filePath: '/a.mp3', played: true },
      { id: 'b', filePath: '/b.mp3' },
      { id: 'c', filePath: '/c.mp3' },
      { id: 'd', filePath: '/d.mp3' }
    ])
  })

  it('setSavedTrackPlayed ticks the addressed entry only, and keeps its note', () => {
    const withNote = [saved[0], { id: 'b', filePath: '/b.mp3', note: 'opener' }, saved[2]]
    expect(setSavedTrackPlayed(withNote, 'b', true)).toEqual([
      saved[0],
      { id: 'b', filePath: '/b.mp3', note: 'opener', played: true },
      saved[2]
    ])
  })

  it('setSavedTrackPlayed unticks by removing the field', () => {
    const ticked = [{ id: 'a', filePath: '/a.mp3', played: true }]
    expect(setSavedTrackPlayed(ticked, 'a', false)).toEqual([{ id: 'a', filePath: '/a.mp3' }])
  })

  it('setSavedTrackPlayed returns null when the entry is not saved or nothing changes', () => {
    expect(setSavedTrackPlayed(saved, 'unsaved-track', true)).toBeNull()
    expect(setSavedTrackPlayed(saved, 'a', false)).toBeNull()
    expect(
      setSavedTrackPlayed([{ id: 'a', filePath: '/a.mp3', played: true }], 'a', true)
    ).toBeNull()
  })

  it('clearSavedPlayed unticks every entry and touches nothing else', () => {
    const ticked = [
      { id: 'a', filePath: '/a.mp3', played: true },
      { id: 'b', filePath: '/b.mp3', note: 'opener', played: true },
      { id: 'c', filePath: '/c.mp3' }
    ]
    expect(clearSavedPlayed(ticked)).toEqual([
      { id: 'a', filePath: '/a.mp3' },
      { id: 'b', filePath: '/b.mp3', note: 'opener' },
      { id: 'c', filePath: '/c.mp3' }
    ])
    expect(clearSavedPlayed(saved)).toBeNull()
  })
})
