// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import PresetManager from './PresetManager'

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
