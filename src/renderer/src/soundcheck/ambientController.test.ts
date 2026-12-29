import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { initialAmbientState } from '../store/ambientSlice'
import { initialTargetState } from '../store/targetSlice'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import type { AmbientSettings } from '../../../shared/types/ambient'
import {
  chooseAmbientFiles,
  initAmbient,
  openAmbientDisplay,
  removeAmbient,
  resetAmbientController,
  saveAmbientSettings,
  selectAmbient,
  setAmbientFit,
  setAmbientText
} from './ambientController'
import { audienceScreenOwner, resetAudienceScreen, showOnAudienceScreen } from './audienceScreen'

const SETTINGS: AmbientSettings = {
  items: [
    { id: 'a', path: '/shows/taverne.png' },
    { id: 'b', path: '/shows/feu.webm' }
  ],
  selectedId: 'a',
  fit: 'cover'
}

let updateVoteDisplay: ReturnType<typeof vi.fn>
let openVoteDisplay: ReturnType<typeof vi.fn>
let getAmbientSettings: ReturnType<typeof vi.fn>
let setAmbientSettings: ReturnType<typeof vi.fn>
let showOpenVisualFileDialog: ReturnType<typeof vi.fn>

const settings = (): AmbientSettings => useAppStore.getState().ambient.settings
const lastScreen = (): unknown => updateVoteDisplay.mock.calls.at(-1)?.[0]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  updateVoteDisplay = vi.fn(() => Promise.resolve())
  openVoteDisplay = vi.fn(() => Promise.resolve())
  getAmbientSettings = vi.fn(() => Promise.resolve(SETTINGS))
  setAmbientSettings = vi.fn((next: AmbientSettings) => Promise.resolve(next))
  showOpenVisualFileDialog = vi.fn(() => Promise.resolve([]))
  ;(globalThis as unknown as { window: unknown }).window = {
    api: {
      updateVoteDisplay,
      openVoteDisplay,
      getAmbientSettings,
      setAmbientSettings,
      showOpenVisualFileDialog
    }
  }
  resetAudienceScreen()
  resetAmbientController()
  useAppStore.setState({
    ambient: initialAmbientState,
    target: initialTargetState,
    soundcheck: initialSoundcheckState,
    notices: []
  })
})

describe('loading and saving', () => {
  it('loads the saved list when the app starts', async () => {
    await initAmbient()
    expect(settings()).toEqual(SETTINGS)
  })

  it('keeps the empty list, and says so, when the list cannot be loaded', async () => {
    getAmbientSettings.mockRejectedValue(new Error('disk'))
    await initAmbient()
    expect(settings()).toEqual(initialAmbientState.settings)
    expect(useAppStore.getState().notices).toHaveLength(1)
  })

  it('applies a change at once, then keeps what the main process saved', async () => {
    let answer: (saved: AmbientSettings) => void = () => {}
    setAmbientSettings.mockReturnValue(
      new Promise<AmbientSettings>((resolve) => (answer = resolve))
    )
    const saving = saveAmbientSettings({ ...SETTINGS, selectedId: 'b' })
    expect(settings().selectedId).toBe('b')
    answer({ ...SETTINGS, selectedId: null })
    await saving
    expect(settings().selectedId).toBeNull()
  })

  it('makes a change valid before applying it', async () => {
    setAmbientSettings.mockReturnValue(new Promise(() => {}))
    void saveAmbientSettings({ ...SETTINGS, selectedId: 'gone' })
    expect(settings().selectedId).toBeNull()
  })

  it('ignores the answer to a save that another one has replaced', async () => {
    const answers: ((saved: AmbientSettings) => void)[] = []
    setAmbientSettings.mockImplementation(
      () => new Promise<AmbientSettings>((resolve) => answers.push(resolve))
    )
    const first = saveAmbientSettings({ ...SETTINGS, selectedId: 'a' })
    const second = saveAmbientSettings({ ...SETTINGS, selectedId: 'b' })
    answers[0]({ ...SETTINGS, selectedId: 'a' })
    await first
    expect(settings().selectedId).toBe('b')
    answers[1]({ ...SETTINGS, selectedId: 'b' })
    await second
    expect(settings().selectedId).toBe('b')
  })

  it('keeps the change for this session, and says so, when saving fails', async () => {
    setAmbientSettings.mockRejectedValue(new Error('disk full'))
    await saveAmbientSettings({ ...SETTINGS, fit: 'contain' })
    expect(settings().fit).toBe('contain')
    expect(useAppStore.getState().notices).toHaveLength(1)
  })
})

describe('editing the list', () => {
  beforeEach(async () => {
    await initAmbient()
  })

  it('adds the chosen files and selects the first of them', async () => {
    showOpenVisualFileDialog.mockResolvedValue(['/shows/forêt.jpg', '/shows/pluie.mp4'])
    await chooseAmbientFiles()
    expect(settings().items.map((item) => item.path)).toEqual([
      '/shows/taverne.png',
      '/shows/feu.webm',
      '/shows/forêt.jpg',
      '/shows/pluie.mp4'
    ])
    expect(settings().selectedId).toBe(settings().items[2].id)
    expect(setAmbientSettings).toHaveBeenCalledTimes(1)
  })

  it('saves nothing when the dialog is cancelled, or brings nothing new', async () => {
    await chooseAmbientFiles()
    showOpenVisualFileDialog.mockResolvedValue(['/shows/taverne.png'])
    await chooseAmbientFiles()
    expect(setAmbientSettings).not.toHaveBeenCalled()
    expect(settings()).toEqual(SETTINGS)
  })

  it('selects, removes and places', async () => {
    await selectAmbient('b')
    expect(settings().selectedId).toBe('b')
    await setAmbientFit('contain')
    expect(settings().fit).toBe('contain')
    await removeAmbient('b')
    expect(settings().items).toEqual([{ id: 'a', path: '/shows/taverne.png' }])
    expect(settings().selectedId).toBeNull()
  })
})

describe('the audience screen', () => {
  beforeEach(async () => {
    await initAmbient()
  })

  it('opens on the selected background and takes the screen', async () => {
    await openAmbientDisplay()
    expect(lastScreen()).toEqual({ phase: 'ambient', path: '/shows/taverne.png', fit: 'cover' })
    expect(openVoteDisplay).toHaveBeenCalledTimes(1)
    expect(audienceScreenOwner()).toBe('ambient')
  })

  it('opens on the stone alone when nothing is selected', async () => {
    await selectAmbient(null)
    await openAmbientDisplay()
    expect(lastScreen()).toEqual({ phase: 'ambient', path: null, fit: 'cover' })
  })

  it('follows the selection and the placement while the ambiance has the screen', async () => {
    await openAmbientDisplay()
    await selectAmbient('b')
    expect(lastScreen()).toEqual({ phase: 'ambient', path: '/shows/feu.webm', fit: 'cover' })
    await setAmbientFit('contain')
    expect(lastScreen()).toEqual({ phase: 'ambient', path: '/shows/feu.webm', fit: 'contain' })
    await removeAmbient('b')
    expect(lastScreen()).toEqual({ phase: 'ambient', path: null, fit: 'contain' })
  })

  it('sends each change once, not again when the save is confirmed', async () => {
    await openAmbientDisplay()
    updateVoteDisplay.mockClear()
    await selectAmbient('b')
    expect(updateVoteDisplay).toHaveBeenCalledTimes(1)
  })

  it('leaves the screen alone while a vote or the target has it', async () => {
    await selectAmbient('b')
    await chooseAmbientFiles()
    expect(updateVoteDisplay).not.toHaveBeenCalled()

    await openAmbientDisplay()
    showOnAudienceScreen('vote', { phase: 'ready', labels: ['Pizza', 'Sushi'] })
    updateVoteDisplay.mockClear()
    await selectAmbient('a')
    expect(updateVoteDisplay).not.toHaveBeenCalled()
    expect(audienceScreenOwner()).toBe('vote')
  })
})

describe('the text', () => {
  beforeEach(async () => {
    await initAmbient()
  })

  it('is saved tidy, and removed by an empty text', async () => {
    await setAmbientText('  Entracte  ')
    expect(settings().text).toBe('Entracte')
    expect(setAmbientSettings).toHaveBeenLastCalledWith({ ...SETTINGS, text: 'Entracte' })

    await setAmbientText('   ')
    expect(settings()).toEqual(SETTINGS)
    expect(setAmbientSettings).toHaveBeenLastCalledWith(SETTINGS)
  })

  it('saves nothing when the text does not change', async () => {
    await setAmbientText('Entracte')
    setAmbientSettings.mockClear()
    await setAmbientText(' Entracte ')
    expect(setAmbientSettings).not.toHaveBeenCalled()
  })

  it('appears on the screen at once when the ambiance has it', async () => {
    await openAmbientDisplay()
    await setAmbientText('Entracte')
    expect(lastScreen()).toEqual({
      phase: 'ambient',
      path: '/shows/taverne.png',
      fit: 'cover',
      text: 'Entracte'
    })
  })

  it('does not take the screen from a vote', async () => {
    showOnAudienceScreen('vote', { phase: 'ready', labels: ['A', 'B'] })
    updateVoteDisplay.mockClear()
    await setAmbientText('Entracte')
    expect(updateVoteDisplay).not.toHaveBeenCalled()
    expect(audienceScreenOwner()).toBe('vote')
  })
})
