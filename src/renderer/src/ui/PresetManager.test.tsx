// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PresetManager from './PresetManager'
import { useAppStore } from '../store/appStore'
import type { Preset } from '../../../shared/types/preset'

const applyPresetMock = vi.fn<(preset: Preset) => Promise<string[]>>(() => Promise.resolve([]))
vi.mock('../presets/applyPreset', () => ({
  applyPreset: (preset: Preset) => applyPresetMock(preset)
}))

afterEach(cleanup)

let writePreset: ReturnType<typeof vi.fn>
let listPresets: ReturnType<typeof vi.fn>
let readPreset: ReturnType<typeof vi.fn>
let deletePreset: ReturnType<typeof vi.fn>

const fakePreset = { pads: {}, mixer: {} } as unknown as Preset

beforeEach(() => {
  writePreset = vi.fn(() => Promise.resolve())
  listPresets = vi.fn(() => Promise.resolve<string[]>(['saved-a', 'saved-b']))
  readPreset = vi.fn(() => Promise.resolve(fakePreset))
  deletePreset = vi.fn(() => Promise.resolve())
  applyPresetMock.mockClear()
  applyPresetMock.mockResolvedValue([])

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePreset, listPresets, readPreset, deletePreset }
  })
})

describe('PresetManager save flow', () => {
  it('saves a new (never-used) name without asking for confirmation', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)

    await user.type(screen.getByRole('textbox', { name: /preset name/i }), 'my-set')
    await user.click(screen.getByRole('button', { name: /save preset/i }))

    expect(listPresets).toHaveBeenCalled()
    expect(writePreset).toHaveBeenCalledWith('my-set', expect.any(Object))
  })

  it('confirms before overwriting a name that already exists, and skips the write if declined', async () => {
    listPresets.mockResolvedValue(['existing'])
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const user = userEvent.setup()
    render(<PresetManager />)

    await user.type(screen.getByRole('textbox', { name: /preset name/i }), 'existing')
    await user.click(screen.getByRole('button', { name: /save preset/i }))

    expect(confirmSpy).toHaveBeenCalled()
    expect(writePreset).not.toHaveBeenCalled()
  })

  it('writes the preset when the user confirms the overwrite', async () => {
    listPresets.mockResolvedValue(['existing'])
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const user = userEvent.setup()
    render(<PresetManager />)

    await user.type(screen.getByRole('textbox', { name: /preset name/i }), 'existing')
    await user.click(screen.getByRole('button', { name: /save preset/i }))

    expect(writePreset).toHaveBeenCalledWith('existing', expect.any(Object))
  })

  it('does not call writePreset when the name field is empty', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)

    await user.click(screen.getByRole('button', { name: /save preset/i }))

    expect(writePreset).not.toHaveBeenCalled()
  })
})

describe('PresetManager list + load flow', () => {
  it('lists every saved preset by name as a row', async () => {
    render(<PresetManager />)

    await waitFor(() => expect(listPresets).toHaveBeenCalled())
    expect(screen.getByTestId('preset-row-saved-a')).toHaveTextContent('saved-a')
    expect(screen.getByTestId('preset-row-saved-b')).toHaveTextContent('saved-b')
  })

  it('shows an empty state when no presets exist', async () => {
    listPresets.mockResolvedValue([])
    render(<PresetManager />)

    await waitFor(() => expect(listPresets).toHaveBeenCalled())
    expect(screen.getByText(/no saved presets yet/i)).toBeInTheDocument()
  })

  it('loading the selected preset reads it and applies it, with no alert when nothing is missing', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await user.click(screen.getByTestId('preset-row-saved-a'))
    await user.click(screen.getByRole('button', { name: /^load preset$/i }))

    await waitFor(() => expect(readPreset).toHaveBeenCalledWith('saved-a'))
    expect(applyPresetMock).toHaveBeenCalledWith(fakePreset)
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('shows exactly one alert listing missing files when applyPreset reports them', async () => {
    applyPresetMock.mockResolvedValue(['/music/missing.wav'])
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await user.click(screen.getByTestId('preset-row-saved-a'))
    await user.click(screen.getByRole('button', { name: /^load preset$/i }))

    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1))
    expect(alertSpy.mock.calls[0][0]).toContain('/music/missing.wav')
  })
})

describe('PresetManager per-row edit/delete icons', () => {
  it('clicking the delete icon on a row deletes that preset without requiring selection first', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    listPresets.mockResolvedValueOnce(['saved-a', 'saved-b']).mockResolvedValueOnce(['saved-b'])
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(screen.getByTestId('preset-row-saved-a')).toBeInTheDocument())

    await user.click(screen.getByTestId('preset-row-saved-a-delete'))

    expect(deletePreset).toHaveBeenCalledWith('saved-a')
    await waitFor(() => expect(screen.queryByTestId('preset-row-saved-a')).not.toBeInTheDocument())
  })

  it('clicking the edit icon on a row shows an editable input prefilled with its name', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(screen.getByTestId('preset-row-saved-a')).toBeInTheDocument())

    await user.click(screen.getByTestId('preset-row-saved-a-edit'))

    expect(screen.getByDisplayValue('saved-a')).toBeInTheDocument()
  })

  it('committing a rename writes under the new name and deletes the old one', async () => {
    readPreset.mockResolvedValue(fakePreset)
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(screen.getByTestId('preset-row-saved-a')).toBeInTheDocument())

    await user.click(screen.getByTestId('preset-row-saved-a-edit'))
    const input = screen.getByDisplayValue('saved-a')
    await user.clear(input)
    await user.type(input, 'renamed{Enter}')

    await waitFor(() => expect(readPreset).toHaveBeenCalledWith('saved-a'))
    expect(writePreset).toHaveBeenCalledWith('renamed', fakePreset)
    expect(deletePreset).toHaveBeenCalledWith('saved-a')
  })

  it('pressing Escape while editing cancels the rename', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(screen.getByTestId('preset-row-saved-a')).toBeInTheDocument())

    await user.click(screen.getByTestId('preset-row-saved-a-edit'))
    const input = screen.getByDisplayValue('saved-a')
    await user.type(input, '-extra{Escape}')

    expect(writePreset).not.toHaveBeenCalled()
    expect(screen.getByTestId('preset-row-saved-a')).toHaveTextContent('saved-a')
  })
})

describe('PresetManager delete flow', () => {
  it('does not call deletePreset without confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await user.click(screen.getByTestId('preset-row-saved-a'))
    await user.click(screen.getByRole('button', { name: /delete preset/i }))

    expect(deletePreset).not.toHaveBeenCalled()
  })

  it('calls deletePreset with the selected name once confirmed, and the row disappears', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    listPresets.mockResolvedValueOnce(['saved-a', 'saved-b']).mockResolvedValueOnce(['saved-b'])
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(screen.getByTestId('preset-row-saved-a')).toBeInTheDocument())

    await user.click(screen.getByTestId('preset-row-saved-a'))
    await user.click(screen.getByRole('button', { name: /delete preset/i }))

    expect(deletePreset).toHaveBeenCalledWith('saved-a')
    await waitFor(() => expect(screen.queryByTestId('preset-row-saved-a')).not.toBeInTheDocument())
  })

  it('does not touch the live store state when deleting', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    const padsBefore = useAppStore.getState().pads
    const mixerBefore = useAppStore.getState().mixer

    await user.click(screen.getByTestId('preset-row-saved-a'))
    await user.click(screen.getByRole('button', { name: /delete preset/i }))

    expect(useAppStore.getState().pads).toBe(padsBefore)
    expect(useAppStore.getState().mixer).toBe(mixerBefore)
  })
})
