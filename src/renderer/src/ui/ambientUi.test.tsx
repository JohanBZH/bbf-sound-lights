// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import AmbientPanel from './AmbientPanel'
import AmbientScreen from './AmbientDisplay'
import NotesVotePanel from './NotesVotePanel'
import { useAppStore } from '../store/appStore'
import { resetAmbientController } from '../soundcheck/ambientController'
import { resetAudienceScreen } from '../soundcheck/audienceScreen'
import { mediaUrlForPath } from '../../../shared/mediaUrl'
import type { AmbientSettings } from '../../../shared/types/ambient'

const PICTURE = '/shows/La taverne.png'
const VIDEO = '/shows/feu.webm'
const SETTINGS: AmbientSettings = {
  items: [
    { id: 'a', path: PICTURE },
    { id: 'b', path: VIDEO }
  ],
  selectedId: 'a',
  fit: 'cover'
}

let api: Record<string, ReturnType<typeof vi.fn>>

const settings = (): AmbientSettings => useAppStore.getState().ambient.settings
const tile = (id: string): HTMLElement => screen.getByTestId(`ambient-tile-${id}`)

beforeEach(() => {
  api = {
    setAmbientSettings: vi.fn((next: AmbientSettings) => Promise.resolve(next)),
    showOpenVisualFileDialog: vi.fn(() => Promise.resolve([])),
    findMissingFiles: vi.fn(() => Promise.resolve([])),
    updateVoteDisplay: vi.fn(() => Promise.resolve()),
    openVoteDisplay: vi.fn(() => Promise.resolve())
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  resetAmbientController()
  resetAudienceScreen()
  act(() => {
    useAppStore.setState({ ambient: { settings: SETTINGS }, notices: [] })
  })
})

afterEach(cleanup)

describe('AmbientPanel', () => {
  it('lists the stone and every background, with the selected one marked', () => {
    render(<AmbientPanel />)
    expect(tile('none')).toHaveAttribute('aria-pressed', 'false')
    expect(tile('a')).toHaveAttribute('aria-pressed', 'true')
    expect(tile('a')).toHaveTextContent('La taverne.png')
    expect(tile('b')).toHaveAttribute('aria-pressed', 'false')
    expect(tile('b')).toHaveTextContent('feu.webm')
  })

  it('shows a picture as a picture and a video as its first frame, never playing', () => {
    render(<AmbientPanel />)
    const picture = tile('a').querySelector('img')
    expect(picture).toHaveAttribute('src', mediaUrlForPath(PICTURE))
    const video = tile('b').querySelector('video')
    expect(video).toHaveAttribute('src', mediaUrlForPath(VIDEO))
    expect(video).not.toHaveAttribute('autoplay')
  })

  it('selects a background, or the stone, on a click', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(tile('b'))
    expect(settings().selectedId).toBe('b')
    expect(tile('b')).toHaveAttribute('aria-pressed', 'true')
    await user.click(tile('none'))
    expect(settings().selectedId).toBeNull()
    expect(tile('none')).toHaveAttribute('aria-pressed', 'true')
    expect(api.setAmbientSettings).toHaveBeenLastCalledWith({ ...SETTINGS, selectedId: null })
  })

  it('removes a background without selecting it', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(screen.getByRole('button', { name: 'Remove feu.webm' }))
    expect(screen.queryByTestId('ambient-tile-b')).not.toBeInTheDocument()
    expect(settings().selectedId).toBe('a')
  })

  it('adds the files picked in the dialog', async () => {
    api.showOpenVisualFileDialog.mockResolvedValue(['/shows/forêt.jpg'])
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(screen.getByTestId('ambient-add'))
    await waitFor(() => expect(settings().items).toHaveLength(3))
    expect(screen.getByText('forêt.jpg')).toBeInTheDocument()
  })

  it('chooses how a background is placed', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    expect(screen.getByTestId('ambient-fit-cover')).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByTestId('ambient-fit-contain'))
    expect(settings().fit).toBe('contain')
    expect(screen.getByTestId('ambient-fit-contain')).toHaveAttribute('aria-pressed', 'true')
  })

  it('marks a file that is no longer there, and does not try to draw it', async () => {
    api.findMissingFiles.mockResolvedValue([VIDEO])
    render(<AmbientPanel />)
    await waitFor(() => expect(tile('b')).toHaveAttribute('data-missing', 'true'))
    expect(api.findMissingFiles).toHaveBeenCalledWith([PICTURE, VIDEO])
    expect(tile('b')).toHaveTextContent('File not found')
    expect(tile('b').querySelector('video')).toBeNull()
    expect(tile('a')).toHaveAttribute('data-missing', 'false')
  })

  it('opens the audience screen on the selection', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(screen.getByRole('button', { name: /show on screen/i }))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    expect(api.updateVoteDisplay).toHaveBeenCalledWith({
      phase: 'ambient',
      path: PICTURE,
      fit: 'cover'
    })
  })

  it('reports a failure to open the screen instead of throwing', async () => {
    api.openVoteDisplay.mockRejectedValue(new Error('no display'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(screen.getByRole('button', { name: /show on screen/i }))
    await waitFor(() => expect(useAppStore.getState().notices).toHaveLength(1))
  })
})

describe('AmbientPanel text', () => {
  const field = (): HTMLInputElement => screen.getByTestId('ambient-text') as HTMLInputElement

  it('typing is a draft: nothing is saved or shown until it is validated', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    expect(screen.getByTestId('ambient-text-apply')).toBeDisabled()

    await user.type(field(), 'Entracte')

    expect(api.setAmbientSettings).not.toHaveBeenCalled()
    expect(api.updateVoteDisplay).not.toHaveBeenCalled()
    expect(screen.getByTestId('ambient-text-apply')).toBeEnabled()
  })

  it('Enter saves the text, and shows it when the ambiance has the screen', async () => {
    const user = userEvent.setup()
    render(<AmbientPanel />)
    await user.click(screen.getByRole('button', { name: /show on screen/i }))

    await user.type(field(), ' Entracte {Enter}')

    await waitFor(() => expect(settings().text).toBe('Entracte'))
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'ambient',
      path: PICTURE,
      fit: 'cover',
      text: 'Entracte'
    })
    expect(field()).toHaveValue('Entracte')
    expect(screen.getByTestId('ambient-text-apply')).toBeDisabled()
  })

  it('Escape gives the draft up and brings back the text in place', async () => {
    act(() => {
      useAppStore.setState({ ambient: { settings: { ...SETTINGS, text: 'Bienvenue' } } })
    })
    const user = userEvent.setup()
    render(<AmbientPanel />)
    expect(field()).toHaveValue('Bienvenue')

    await user.type(field(), ' à tous')
    expect(field()).toHaveValue('Bienvenue à tous')
    await user.keyboard('{Escape}')

    expect(field()).toHaveValue('Bienvenue')
    expect(api.setAmbientSettings).not.toHaveBeenCalled()
  })

  it('the remove button takes the text off', async () => {
    act(() => {
      useAppStore.setState({ ambient: { settings: { ...SETTINGS, text: 'Bienvenue' } } })
    })
    const user = userEvent.setup()
    render(<AmbientPanel />)

    await user.click(screen.getByRole('button', { name: 'Remove the text' }))

    await waitFor(() => expect(settings()).toEqual(SETTINGS))
    expect(field()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Remove the text' })).toBeDisabled()
  })
})

describe('NotesVotePanel', () => {
  it('has an Ambiance tab', async () => {
    const user = userEvent.setup()
    render(<NotesVotePanel />)
    await user.click(screen.getByRole('tab', { name: 'Ambiance' }))
    expect(screen.getByTestId('ambient-panel')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Ambiance' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('AmbientScreen', () => {
  const root = (): HTMLElement => screen.getByTestId('ambient-display')
  const media = (): HTMLElement => screen.getByTestId('ambient-display-media')

  it('shows the stone alone when there is no file', () => {
    render(<AmbientScreen state={{ phase: 'ambient', path: null, fit: 'cover' }} />)
    expect(root()).toHaveAttribute('data-shown', 'none')
    expect(screen.queryByTestId('ambient-display-media')).toBeNull()
  })

  it('shows a picture once it is loaded, placed as asked', () => {
    render(<AmbientScreen state={{ phase: 'ambient', path: PICTURE, fit: 'contain' }} />)
    expect(media().tagName).toBe('IMG')
    expect(media()).toHaveAttribute('src', mediaUrlForPath(PICTURE))
    expect(root()).toHaveAttribute('data-fit', 'contain')
    // Hidden until there is something to show: the stylesheet fades it in from there.
    expect(root()).toHaveAttribute('data-shown', 'loading')
    fireEvent.load(media())
    expect(root()).toHaveAttribute('data-shown', 'image')
  })

  it('plays a video in a loop, without its sound', () => {
    render(<AmbientScreen state={{ phase: 'ambient', path: VIDEO, fit: 'cover' }} />)
    const video = media() as HTMLVideoElement
    expect(video.tagName).toBe('VIDEO')
    expect(video).toHaveAttribute('src', mediaUrlForPath(VIDEO))
    expect(video.loop).toBe(true)
    expect(video.muted).toBe(true)
    expect(video.autoplay).toBe(true)
    fireEvent.loadedData(video)
    expect(root()).toHaveAttribute('data-shown', 'video')
  })

  it('falls back to the stone when the file cannot be shown', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<AmbientScreen state={{ phase: 'ambient', path: PICTURE, fit: 'cover' }} />)
    fireEvent.error(media())
    expect(root()).toHaveAttribute('data-shown', 'none')
    expect(screen.queryByTestId('ambient-display-media')).toBeNull()
    expect(logged).toHaveBeenCalled()
  })

  it('shows the stone for a file that is neither a picture nor a video', () => {
    render(<AmbientScreen state={{ phase: 'ambient', path: '/shows/notes.txt', fit: 'cover' }} />)
    expect(root()).toHaveAttribute('data-shown', 'none')
  })

  it('shows the text in the lettering of a vote, over the background or the stone', () => {
    const { unmount } = render(
      <AmbientScreen state={{ phase: 'ambient', path: PICTURE, fit: 'cover', text: 'Entracte' }} />
    )
    const text = screen.getByTestId('ambient-display-text')
    expect(text).toHaveTextContent('Entracte')
    expect(text).toHaveClass('vote-display__title')
    expect(media()).toBeInTheDocument()
    unmount()

    render(
      <AmbientScreen state={{ phase: 'ambient', path: null, fit: 'cover', text: 'Entracte' }} />
    )
    expect(screen.getByTestId('ambient-display-text')).toHaveTextContent('Entracte')
    expect(root()).toHaveAttribute('data-shown', 'none')
  })

  it('shows no text element when there is no text', () => {
    render(<AmbientScreen state={{ phase: 'ambient', path: PICTURE, fit: 'cover' }} />)
    expect(screen.queryByTestId('ambient-display-text')).toBeNull()
  })
})
