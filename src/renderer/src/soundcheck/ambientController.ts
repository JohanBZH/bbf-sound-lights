import { useAppStore } from '../store/appStore'
import { reportError } from '../lib/reportError'
import { newId } from '../../../shared/newId'
import type { AmbientFit, AmbientSettings } from '../../../shared/types/ambient'
import {
  addAmbientFiles,
  ambientDisplayState,
  normalizeAmbientSettings,
  removeAmbientItem,
  tidyAmbientText
} from '../../../shared/ambient/ambient'
import { audienceScreenOwner, openAudienceScreen, showOnAudienceScreen } from './audienceScreen'

// "Ambiance": the audience screen shows a background and nothing else. This module loads and
// saves the list of backgrounds, and keeps the screen in step with the selection, but only
// while the ambiance has the screen: choosing a background during a vote prepares the next
// ambiance, it does not interrupt the vote.

// Counts the saves asked for. The answer to a save is only applied if no other was asked
// meanwhile: two quick changes must not show the first one again when its answer comes back.
let saves = 0

function apply(settings: AmbientSettings): void {
  useAppStore.getState().setAmbientSettings(settings)
  if (audienceScreenOwner() === 'ambient') {
    showOnAudienceScreen('ambient', ambientDisplayState(settings))
  }
}

export async function initAmbient(): Promise<void> {
  try {
    useAppStore.getState().setAmbientSettings(await window.api.getAmbientSettings())
  } catch (error) {
    reportError('Could not load the ambient backgrounds', error)
  }
}

/** Test hook. */
export function resetAmbientController(): void {
  saves = 0
}

/**
 * Applies new settings at once and saves them. What is kept is what the main process says it
 * saved (the same settings, made valid).
 */
export async function saveAmbientSettings(settings: AmbientSettings): Promise<void> {
  const save = ++saves
  apply(normalizeAmbientSettings(settings))
  try {
    const saved = await window.api.setAmbientSettings(settings)
    if (save === saves) apply(saved)
  } catch (error) {
    reportError('The ambient backgrounds are not saved (they apply until the app closes)', error)
  }
}

const current = (): AmbientSettings => useAppStore.getState().ambient.settings

/** Asks for files and adds them to the list. The first one added becomes the selection. */
export async function chooseAmbientFiles(): Promise<void> {
  const filePaths = await window.api.showOpenVisualFileDialog()
  if (filePaths.length === 0) return
  const next = addAmbientFiles(current(), filePaths, newId)
  if (next !== current()) await saveAmbientSettings(next)
}

/** Selects a background. null: the stone alone. */
export function selectAmbient(id: string | null): Promise<void> {
  return saveAmbientSettings({ ...current(), selectedId: id })
}

export function removeAmbient(id: string): Promise<void> {
  return saveAmbientSettings(removeAmbientItem(current(), id))
}

export function setAmbientFit(fit: AmbientFit): Promise<void> {
  return saveAmbientSettings({ ...current(), fit })
}

/** Sets the line shown in the middle of the screen. An empty text removes it. */
export function setAmbientText(text: string): Promise<void> {
  const tidy = tidyAmbientText(text)
  if (tidy === (current().text ?? '')) return Promise.resolve()
  const next: AmbientSettings = { ...current() }
  if (tidy === '') delete next.text
  else next.text = tidy
  return saveAmbientSettings(next)
}

/** Opens the audience window (or brings it back) on the selected background. */
export async function openAmbientDisplay(): Promise<void> {
  await openAudienceScreen('ambient', ambientDisplayState(current()))
}
