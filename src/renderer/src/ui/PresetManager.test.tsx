// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PresetManager from './PresetManager'
import type { Preset } from '../../../shared/types/preset'

const applyPresetMock = vi.fn<(preset: Preset) => Promise<string[]>>(() => Promise.resolve([]))
vi.mock('../presets/applyPreset', () => ({
  applyPreset: (preset: Preset) => applyPresetMock(preset)
}))

afterEach(cleanup)

let writePreset: ReturnType<typeof vi.fn>
let listPresets: ReturnType<typeof vi.fn>
let readPreset: ReturnType<typeof vi.fn>

const fakePreset = { pads: {}, mixer: {} } as unknown as Preset

beforeEach(() => {
  writePreset = vi.fn(() => Promise.resolve())
  listPresets = vi.fn(() => Promise.resolve<string[]>(['saved-a', 'saved-b']))
  readPreset = vi.fn(() => Promise.resolve(fakePreset))
  applyPresetMock.mockClear()
  applyPresetMock.mockResolvedValue([])

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePreset, listPresets, readPreset }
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

describe('PresetManager load flow', () => {
  it('lists saved presets in the selector', async () => {
    render(<PresetManager />)

    await waitFor(() => expect(listPresets).toHaveBeenCalled())
    expect(screen.getByRole('option', { name: 'saved-a' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'saved-b' })).toBeInTheDocument()
  })

  it('loading the selected preset reads it and applies it, with no alert when nothing is missing', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<PresetManager />)
    await waitFor(() => expect(listPresets).toHaveBeenCalled())

    await user.selectOptions(screen.getByRole('combobox', { name: /load preset/i }), 'saved-a')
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

    await user.selectOptions(screen.getByRole('combobox', { name: /load preset/i }), 'saved-a')
    await user.click(screen.getByRole('button', { name: /^load preset$/i }))

    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1))
    expect(alertSpy.mock.calls[0][0]).toContain('/music/missing.wav')
  })
})
