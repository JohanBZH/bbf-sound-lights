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
    await user.clear(input)
    await user.type(input, 'renamed{Enter}')

    await waitFor(() => expect(readPreset).toHaveBeenCalledWith('saved-a'))
    expect(writePreset).toHaveBeenCalledWith('renamed', fakePreset)
    expect(deletePreset).toHaveBeenCalledWith('saved-a')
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
