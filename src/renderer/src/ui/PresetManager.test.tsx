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
let renamePreset: ReturnType<typeof vi.fn>

const fakePreset = { pads: {}, mixer: {} } as unknown as Preset

beforeEach(() => {
  writePreset = vi.fn(() => Promise.resolve())
  listPresets = vi.fn(() => Promise.resolve<string[]>(['saved-a', 'saved-b']))
  readPreset = vi.fn(() => Promise.resolve(fakePreset))
  deletePreset = vi.fn(() => Promise.resolve())
  renamePreset = vi.fn(() => Promise.resolve())
  applyPresetMock.mockClear()
  applyPresetMock.mockResolvedValue([])

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePreset, listPresets, readPreset, deletePreset, renamePreset }
  })
  useAppStore.setState({ notices: [] })
})

async function selectPreset(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.click(screen.getByRole('combobox'))
  await user.click(await screen.findByRole('option', { name }))
}

describe('PresetManager', () => {
  it('lists every saved preset as a selectable option', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await user.click(screen.getByRole('combobox'))

    expect(await screen.findByRole('option', { name: 'saved-a' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'saved-b' })).toBeInTheDocument()
  })

  it('Load/Rename/Delete are disabled until a preset is selected', async () => {
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    expect(screen.getByRole('button', { name: /load preset/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /rename preset/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /delete preset/i })).toBeDisabled()
  })

  it('loading the selected preset reads it and applies it, with no dialog when nothing is missing', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /load preset/i }))

    await waitFor(() => expect(readPreset).toHaveBeenCalledWith('saved-a'))
    expect(applyPresetMock).toHaveBeenCalledWith(fakePreset)
    expect(screen.queryByText(/could not be found/i)).not.toBeInTheDocument()
  })

  it('shows a dialog listing missing files when applyPreset reports them', async () => {
    applyPresetMock.mockResolvedValue(['/music/missing.wav'])
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /load preset/i }))

    expect(await screen.findByText(/could not be found/i)).toBeInTheDocument()
    expect(screen.getByText('/music/missing.wav')).toBeInTheDocument()
  })

  it('clicking Rename opens a dialog prefilled with the current name; committing renames it', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /rename preset/i }))
    const input = screen.getByRole('textbox')
    expect(input).toHaveValue('saved-a')
    await user.clear(input)
    await user.type(input, 'renamed{Enter}')

    // One rename in the main process, not "write a copy, then delete the original".
    await waitFor(() => expect(renamePreset).toHaveBeenCalledWith('saved-a', 'renamed', false))
    expect(writePreset).not.toHaveBeenCalled()
    expect(deletePreset).not.toHaveBeenCalled()
  })

  // Regression: renaming onto an existing name silently replaced that preset.
  it('renaming onto the name of another preset asks before replacing it', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /rename preset/i }))
    const input = screen.getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'saved-b{Enter}')

    expect(await screen.findByText(/a preset named "saved-b" already exists/i)).toBeInTheDocument()
    expect(renamePreset).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^replace$/i }))
    await waitFor(() => expect(renamePreset).toHaveBeenCalledWith('saved-a', 'saved-b', true))
  })

  it('a preset that cannot be read is reported instead of failing silently', async () => {
    readPreset.mockRejectedValue(
      new Error(
        `Error invoking remote method 'preset:read': Error: The preset "saved-a" is damaged and cannot be read.`
      )
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /load preset/i }))

    await waitFor(() => expect(useAppStore.getState().notices).toHaveLength(1))
    expect(useAppStore.getState().notices[0].message).toBe(
      'Could not load the preset "saved-a": The preset "saved-a" is damaged and cannot be read.'
    )
    expect(applyPresetMock).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('deleting requires confirmation via the dialog', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /delete preset/i }))

    expect(deletePreset).not.toHaveBeenCalled()
    expect(screen.getByText(/delete the preset "saved-a"/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^delete$/i }))

    expect(deletePreset).toHaveBeenCalledWith('saved-a')
  })

  it('does not touch the live store state when deleting', async () => {
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    const padsBefore = useAppStore.getState().pads
    const mixerBefore = useAppStore.getState().mixer

    await selectPreset(user, 'saved-a')
    await user.click(screen.getByRole('button', { name: /delete preset/i }))
    await user.click(screen.getByRole('button', { name: /^delete$/i }))

    expect(useAppStore.getState().pads).toBe(padsBefore)
    expect(useAppStore.getState().mixer).toBe(mixerBefore)
  })

  it('refetches the preset list when presetLibraryVersion is bumped', async () => {
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalledTimes(1))

    listPresets.mockResolvedValue(['saved-a', 'saved-b', 'saved-c'])
    useAppStore.getState().refreshPresetLibrary()

    await waitFor(() => expect(listPresets).toHaveBeenCalledTimes(2))
  })
})
