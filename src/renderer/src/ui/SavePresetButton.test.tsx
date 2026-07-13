// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import SavePresetButton from './SavePresetButton'
import { useAppStore } from '../store/appStore'

afterEach(cleanup)

let writePreset: ReturnType<typeof vi.fn>
let listPresets: ReturnType<typeof vi.fn>

beforeEach(() => {
  writePreset = vi.fn(() => Promise.resolve())
  listPresets = vi.fn(() => Promise.resolve<string[]>([]))
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { writePreset, listPresets }
  })
})

describe('SavePresetButton', () => {
  it('opens the name dialog, saves a new (never-used) name without confirmation, and bumps presetLibraryVersion', async () => {
    const versionBefore = useAppStore.getState().presetLibraryVersion
    const user = userEvent.setup()
    render(<SavePresetButton />)

    await user.click(screen.getByRole('button', { name: /save preset/i }))
    await user.type(screen.getByRole('textbox'), 'my-set{Enter}')

    expect(writePreset).toHaveBeenCalledWith('my-set', expect.any(Object))
    expect(useAppStore.getState().presetLibraryVersion).toBe(versionBefore + 1)
  })

  it('confirms before overwriting a name that already exists, and skips the write if declined', async () => {
    listPresets.mockResolvedValue(['existing'])
    const user = userEvent.setup()
    render(<SavePresetButton />)

    await user.click(screen.getByRole('button', { name: /save preset/i }))
    await user.type(screen.getByRole('textbox'), 'existing{Enter}')

    expect(await screen.findByText(/already exists/i)).toBeInTheDocument()
    expect(writePreset).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(writePreset).not.toHaveBeenCalled()
  })

  it('writes the preset when the user confirms the overwrite', async () => {
    listPresets.mockResolvedValue(['existing'])
    const user = userEvent.setup()
    render(<SavePresetButton />)

    await user.click(screen.getByRole('button', { name: /save preset/i }))
    await user.type(screen.getByRole('textbox'), 'existing{Enter}')
    await user.click(await screen.findByRole('button', { name: /overwrite/i }))

    expect(writePreset).toHaveBeenCalledWith('existing', expect.any(Object))
  })

  it('does not call writePreset when the name field is left empty', async () => {
    const user = userEvent.setup()
    render(<SavePresetButton />)

    await user.click(screen.getByRole('button', { name: /save preset/i }))
    await user.click(screen.getByRole('button', { name: /^save$/i }))

    expect(writePreset).not.toHaveBeenCalled()
  })
})
