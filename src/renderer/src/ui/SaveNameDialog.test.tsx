// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import SaveNameDialog from './SaveNameDialog'

afterEach(cleanup)

describe('SaveNameDialog', () => {
  it('does not render when closed', () => {
    render(<SaveNameDialog open={false} onSave={vi.fn()} onCancel={vi.fn()} />)

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('renders a name input and Save/Cancel buttons when open', () => {
    render(<SaveNameDialog open onSave={vi.fn()} onCancel={vi.fn()} />)

    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument()
  })

  it('calls onSave with the entered name when Save is clicked', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={vi.fn()} />)

    await user.type(screen.getByRole('textbox'), 'my playlist')
    await user.click(screen.getByRole('button', { name: /save/i }))

    expect(onSave).toHaveBeenCalledWith('my playlist')
  })

  it('calls onSave when Enter is pressed in the input', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={vi.fn()} />)

    await user.type(screen.getByRole('textbox'), 'my playlist{Enter}')

    expect(onSave).toHaveBeenCalledWith('my playlist')
  })

  it('does not call onSave when the name is empty', async () => {
    const onSave = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={onSave} onCancel={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /save/i }))

    expect(onSave).not.toHaveBeenCalled()
  })

  it('calls onCancel when Cancel is clicked', async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={vi.fn()} onCancel={onCancel} />)

    await user.click(screen.getByRole('button', { name: /cancel/i }))

    expect(onCancel).toHaveBeenCalled()
  })

  it('calls onCancel when Escape is pressed in the input', async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<SaveNameDialog open onSave={vi.fn()} onCancel={onCancel} />)

    await user.type(screen.getByRole('textbox'), '{Escape}')

    expect(onCancel).toHaveBeenCalled()
  })
})
