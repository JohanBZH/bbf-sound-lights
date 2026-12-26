// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import SaveNameDialog from './SaveNameDialog'

afterEach(cleanup)

describe('SaveNameDialog', () => {
  it('starts empty by default and passes the trimmed name to onSave', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={() => {}} />)

    expect(screen.getByRole('textbox')).toHaveValue('')
    await user.type(screen.getByRole('textbox'), '  my set  {Enter}')

    expect(onSave).toHaveBeenCalledWith('my set')
  })

  it('starts with the given name selected, so Enter keeps it and typing replaces it', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open initialName="road-trip" onSave={onSave} onCancel={() => {}} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input).toHaveValue('road-trip')
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe('road-trip'.length)

    await user.keyboard('{Enter}')
    expect(onSave).toHaveBeenCalledWith('road-trip')
  })

  it('refuses an empty name and says so', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={() => {}} />)

    await user.click(screen.getByRole('button', { name: /^save$/i }))

    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a name/i)
  })

  // Regression: "AC/DC night" was accepted here, then failed in the main process with a raw
  // ENOENT, and "../x" was written outside the playlists folder.
  it('refuses a name that cannot be a file name, with the reason next to the field', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={() => {}} />)

    await user.type(screen.getByRole('textbox'), 'AC/DC night{Enter}')
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot contain/i)
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')

    // Correcting the name clears the message and lets the save through.
    await user.clear(screen.getByRole('textbox'))
    await user.type(screen.getByRole('textbox'), 'ACDC night{Enter}')
    expect(onSave).toHaveBeenCalledWith('ACDC night')
  })

  it('does not complain before the first attempt to save', async () => {
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={() => {}} onCancel={() => {}} />)

    await user.type(screen.getByRole('textbox'), 'a/b')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows what saving under the typed name will do, as the name changes', async () => {
    const user = userEvent.setup()
    render(
      <SaveNameDialog
        open
        initialName="set"
        describe={(name) => (name === 'set' ? 'Replaces "set".' : `Creates "${name}".`)}
        onSave={() => {}}
        onCancel={() => {}}
      />
    )

    expect(screen.getByTestId('save-name-hint')).toHaveTextContent('Replaces "set".')
    await user.type(screen.getByRole('textbox'), ' 2')
    expect(screen.getByTestId('save-name-hint')).toHaveTextContent('Creates "set 2".')
  })

  it('opens fresh every time: no name or message left over from the previous use', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SaveNameDialog open onSave={() => {}} onCancel={() => {}} />)
    await user.type(screen.getByRole('textbox'), 'a/b{Enter}')
    expect(screen.getByRole('alert')).toBeInTheDocument()

    rerender(<SaveNameDialog open={false} onSave={() => {}} onCancel={() => {}} />)
    rerender(<SaveNameDialog open onSave={() => {}} onCancel={() => {}} />)

    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Cancel calls onCancel and saves nothing', async () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open initialName="set" onSave={onSave} onCancel={onCancel} />)

    await user.click(screen.getByRole('button', { name: /cancel/i }))

    expect(onCancel).toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('uses the given title and confirm label', () => {
    render(
      <SaveNameDialog
        open
        title="Rename playlist"
        confirmLabel="Rename"
        onSave={() => {}}
        onCancel={() => {}}
      />
    )

    expect(screen.getByText('Rename playlist')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^rename$/i })).toBeInTheDocument()
  })
})
