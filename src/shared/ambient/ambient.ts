import {
  DEFAULT_AMBIENT_SETTINGS,
  type AmbientDisplayState,
  type AmbientFit,
  type AmbientItem,
  type AmbientSettings
} from '../types/ambient'
import { visualKind } from '../visualFormats'

// A list is for a show's handful of backgrounds, not for a photo library: every one of them
// is drawn as a thumbnail in the operator's panel.
export const AMBIENT_MAX_ITEMS = 30

// The text is a title for the hall, in the lettering of a vote's choices: a few words.
export const AMBIENT_TEXT_MAX = 120

/** A text as it is kept and shown: one line, no space at the ends, never longer than the limit. */
export function tidyAmbientText(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return [...raw.replace(/\s+/g, ' ').trim()].slice(0, AMBIENT_TEXT_MAX).join('').trim()
}

function isFit(value: unknown): value is AmbientFit {
  return value === 'cover' || value === 'contain'
}

/**
 * Accepts anything (a hand-edited file, a renderer payload) and returns valid settings: only
 * entries with an id and a path in a format the screen shows, each id and each file once, and
 * a selection that points at one of them or at nothing.
 */
export function normalizeAmbientSettings(raw: unknown): AmbientSettings {
  const input = (raw ?? {}) as Partial<Record<keyof AmbientSettings, unknown>>
  const items: AmbientItem[] = []
  const ids = new Set<string>()
  const paths = new Set<string>()
  for (const entry of Array.isArray(input.items) ? input.items : []) {
    const { id, path } = (entry ?? {}) as Partial<Record<keyof AmbientItem, unknown>>
    if (typeof id !== 'string' || id === '' || ids.has(id)) continue
    if (typeof path !== 'string' || visualKind(path) === null || paths.has(path)) continue
    if (items.length >= AMBIENT_MAX_ITEMS) break
    ids.add(id)
    paths.add(path)
    items.push({ id, path })
  }
  const selectedId =
    typeof input.selectedId === 'string' && ids.has(input.selectedId) ? input.selectedId : null
  const settings: AmbientSettings = {
    items,
    selectedId,
    fit: isFit(input.fit) ? input.fit : DEFAULT_AMBIENT_SETTINGS.fit
  }
  const text = tidyAmbientText(input.text)
  if (text !== '') settings.text = text
  return settings
}

/** The file to show, or null for the stone alone. */
export function selectedAmbientPath(settings: AmbientSettings): string | null {
  return settings.items.find((item) => item.id === settings.selectedId)?.path ?? null
}

/** What the audience screen shows for these settings. */
export function ambientDisplayState(settings: AmbientSettings): AmbientDisplayState {
  const state: AmbientDisplayState = {
    phase: 'ambient',
    path: selectedAmbientPath(settings),
    fit: settings.fit
  }
  const text = tidyAmbientText(settings.text)
  if (text !== '') state.text = text
  return state
}

/**
 * Adds files to the list, skipping those already in it and those the screen cannot show.
 * The first file really added becomes the selection: someone who has just picked a file
 * wants to see it.
 */
export function addAmbientFiles(
  settings: AmbientSettings,
  filePaths: string[],
  newId: () => string
): AmbientSettings {
  const known = new Set(settings.items.map((item) => item.path))
  const added: AmbientItem[] = []
  for (const path of filePaths) {
    if (known.has(path) || visualKind(path) === null) continue
    if (settings.items.length + added.length >= AMBIENT_MAX_ITEMS) break
    known.add(path)
    added.push({ id: newId(), path })
  }
  if (added.length === 0) return settings
  return { ...settings, items: [...settings.items, ...added], selectedId: added[0].id }
}

/** Takes a background off the list. If it was the one shown, the stone takes its place. */
export function removeAmbientItem(settings: AmbientSettings, id: string): AmbientSettings {
  return {
    ...settings,
    items: settings.items.filter((item) => item.id !== id),
    selectedId: settings.selectedId === id ? null : settings.selectedId
  }
}
