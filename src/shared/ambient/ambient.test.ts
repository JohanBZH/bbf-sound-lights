import { describe, it, expect } from 'vitest'
import {
  AMBIENT_MAX_ITEMS,
  addAmbientFiles,
  ambientDisplayState,
  normalizeAmbientSettings,
  removeAmbientItem,
  selectedAmbientPath,
  AMBIENT_TEXT_MAX,
  tidyAmbientText
} from './ambient'
import { DEFAULT_AMBIENT_SETTINGS, type AmbientSettings } from '../types/ambient'

const SETTINGS: AmbientSettings = {
  items: [
    { id: 'a', path: '/shows/taverne.png' },
    { id: 'b', path: '/shows/feu.webm' }
  ],
  selectedId: 'b',
  fit: 'contain'
}

function ids(): () => string {
  let next = 0
  return () => `new-${++next}`
}

describe('normalizeAmbientSettings', () => {
  it('keeps valid settings as they are', () => {
    expect(normalizeAmbientSettings(SETTINGS)).toEqual(SETTINGS)
  })

  it('gives the defaults for anything that is not settings', () => {
    for (const raw of [null, undefined, 'x', 3, [], { items: 'no' }]) {
      expect(normalizeAmbientSettings(raw)).toEqual(DEFAULT_AMBIENT_SETTINGS)
    }
  })

  it('drops entries without an id or a path, and files the screen cannot show', () => {
    const settings = normalizeAmbientSettings({
      items: [
        { id: 'a', path: '/shows/taverne.png' },
        { id: '', path: '/shows/x.png' },
        { id: 'c' },
        { id: 'd', path: '/shows/notes.txt' },
        { id: 'e', path: 42 },
        null,
        'f'
      ]
    })
    expect(settings.items).toEqual([{ id: 'a', path: '/shows/taverne.png' }])
  })

  it('keeps each id and each file once', () => {
    const settings = normalizeAmbientSettings({
      items: [
        { id: 'a', path: '/shows/taverne.png' },
        { id: 'a', path: '/shows/autre.png' },
        { id: 'b', path: '/shows/taverne.png' }
      ]
    })
    expect(settings.items).toEqual([{ id: 'a', path: '/shows/taverne.png' }])
  })

  it('forgets a selection that points at nothing, and an unknown way of fitting', () => {
    expect(normalizeAmbientSettings({ ...SETTINGS, selectedId: 'gone' }).selectedId).toBeNull()
    expect(normalizeAmbientSettings({ ...SETTINGS, selectedId: 7 }).selectedId).toBeNull()
    expect(normalizeAmbientSettings({ ...SETTINGS, fit: 'stretch' }).fit).toBe('cover')
  })

  it('stops at the largest list it accepts', () => {
    const items = Array.from({ length: AMBIENT_MAX_ITEMS + 5 }, (_, index) => ({
      id: `id-${index}`,
      path: `/shows/${index}.png`
    }))
    expect(normalizeAmbientSettings({ items }).items).toHaveLength(AMBIENT_MAX_ITEMS)
  })
})

describe('what the screen shows', () => {
  it('is the selected file, placed as chosen', () => {
    expect(selectedAmbientPath(SETTINGS)).toBe('/shows/feu.webm')
    expect(ambientDisplayState(SETTINGS)).toEqual({
      phase: 'ambient',
      path: '/shows/feu.webm',
      fit: 'contain'
    })
  })

  it('is the stone alone when nothing is selected', () => {
    expect(ambientDisplayState({ ...SETTINGS, selectedId: null })).toEqual({
      phase: 'ambient',
      path: null,
      fit: 'contain'
    })
  })
})

describe('addAmbientFiles', () => {
  it('adds the files at the end and selects the first one added', () => {
    const next = addAmbientFiles(SETTINGS, ['/shows/forêt.jpg', '/shows/pluie.mp4'], ids())
    expect(next.items).toEqual([
      ...SETTINGS.items,
      { id: 'new-1', path: '/shows/forêt.jpg' },
      { id: 'new-2', path: '/shows/pluie.mp4' }
    ])
    expect(next.selectedId).toBe('new-1')
  })

  it('skips a file already in the list, twice in the pick, or that cannot be shown', () => {
    const next = addAmbientFiles(
      SETTINGS,
      ['/shows/taverne.png', '/shows/notes.txt', '/shows/lac.gif', '/shows/lac.gif'],
      ids()
    )
    expect(next.items.map((item) => item.path)).toEqual([
      '/shows/taverne.png',
      '/shows/feu.webm',
      '/shows/lac.gif'
    ])
    expect(next.selectedId).toBe('new-1')
  })

  it('changes nothing, selection included, when no file is added', () => {
    expect(addAmbientFiles(SETTINGS, ['/shows/taverne.png'], ids())).toBe(SETTINGS)
    expect(addAmbientFiles(SETTINGS, [], ids())).toBe(SETTINGS)
  })

  it('never grows past the largest list', () => {
    const full: AmbientSettings = {
      ...SETTINGS,
      items: Array.from({ length: AMBIENT_MAX_ITEMS - 1 }, (_, index) => ({
        id: `id-${index}`,
        path: `/shows/${index}.png`
      }))
    }
    const next = addAmbientFiles(full, ['/shows/x.png', '/shows/y.png'], ids())
    expect(next.items).toHaveLength(AMBIENT_MAX_ITEMS)
    expect(next.items.at(-1)?.path).toBe('/shows/x.png')
  })
})

describe('removeAmbientItem', () => {
  it('takes it off the list and keeps the selection', () => {
    const next = removeAmbientItem(SETTINGS, 'a')
    expect(next.items).toEqual([{ id: 'b', path: '/shows/feu.webm' }])
    expect(next.selectedId).toBe('b')
  })

  it('goes back to the stone when the one shown is removed', () => {
    expect(removeAmbientItem(SETTINGS, 'b').selectedId).toBeNull()
  })
})

describe('the text', () => {
  it('is kept as one tidy line, and left out when empty', () => {
    expect(
      normalizeAmbientSettings({ ...SETTINGS, text: '  Bienvenue \n à   la taverne ' }).text
    ).toBe('Bienvenue à la taverne')
    expect(normalizeAmbientSettings({ ...SETTINGS, text: '   ' })).toEqual(SETTINGS)
    expect(normalizeAmbientSettings({ ...SETTINGS, text: 42 })).toEqual(SETTINGS)
    expect(normalizeAmbientSettings(SETTINGS)).not.toHaveProperty('text')
  })

  it('is cut at the limit, without splitting an accented letter or an emoji', () => {
    expect(tidyAmbientText('é'.repeat(AMBIENT_TEXT_MAX + 30))).toBe('é'.repeat(AMBIENT_TEXT_MAX))
    const cut = tidyAmbientText('a'.repeat(AMBIENT_TEXT_MAX - 1) + '🎭🎭')
    expect([...cut]).toHaveLength(AMBIENT_TEXT_MAX)
    expect(cut.endsWith('🎭')).toBe(true)
  })

  it('goes to the screen with the background, or over the stone alone', () => {
    expect(ambientDisplayState({ ...SETTINGS, text: 'Entracte' })).toEqual({
      phase: 'ambient',
      path: '/shows/feu.webm',
      fit: 'contain',
      text: 'Entracte'
    })
    expect(ambientDisplayState({ ...SETTINGS, selectedId: null, text: 'Entracte' })).toEqual({
      phase: 'ambient',
      path: null,
      fit: 'contain',
      text: 'Entracte'
    })
    expect(ambientDisplayState(SETTINGS)).not.toHaveProperty('text')
  })
})
