// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import SampleLibrary from './SampleLibrary'
import type { ImportedFile } from '../../../shared/types/importedFile'

afterEach(cleanup)

const existingFiles: ImportedFile[] = [
  { path: '/music/kick.wav', name: 'kick.wav', importedAt: '2026-07-01T10:00:00.000Z' },
  { path: '/music/snare.wav', name: 'snare.wav', importedAt: '2026-07-02T10:00:00.000Z' }
]

let showOpenAudioFileDialog: ReturnType<typeof vi.fn>
let addImportedFiles: ReturnType<typeof vi.fn>
let getImportedFiles: ReturnType<typeof vi.fn>

beforeEach(() => {
  showOpenAudioFileDialog = vi.fn(() => Promise.resolve<string[]>([]))
  addImportedFiles = vi.fn(() => Promise.resolve<ImportedFile[]>([]))
  getImportedFiles = vi.fn(() => Promise.resolve(existingFiles))

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      showOpenAudioFileDialog,
      addImportedFiles,
      getImportedFiles
    }
  })
})

describe('SampleLibrary', () => {
  it('loads and lists previously imported files on mount', async () => {
    render(<SampleLibrary onFileClick={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })

  it('clicking Import opens the OS file dialog and adds the selected files to the list', async () => {
    showOpenAudioFileDialog.mockResolvedValue(['/music/hat.wav'])
    const updated = [
      ...existingFiles,
      { path: '/music/hat.wav', name: 'hat.wav', importedAt: '2026-07-04T00:00:00.000Z' }
    ]
    addImportedFiles.mockResolvedValue(updated)

    const user = userEvent.setup()
    render(<SampleLibrary onFileClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /import/i }))

    expect(showOpenAudioFileDialog).toHaveBeenCalled()
    await waitFor(() => expect(addImportedFiles).toHaveBeenCalledWith(['/music/hat.wav']))
    await waitFor(() => expect(screen.getByText('hat.wav')).toBeInTheDocument())
  })

  it('does not call addImportedFiles when the dialog is cancelled (empty selection)', async () => {
    showOpenAudioFileDialog.mockResolvedValue([])

    const user = userEvent.setup()
    render(<SampleLibrary onFileClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /import/i }))

    expect(showOpenAudioFileDialog).toHaveBeenCalled()
    expect(addImportedFiles).not.toHaveBeenCalled()
  })

  it('filters the list via the search input, case-insensitively, by name', async () => {
    const user = userEvent.setup()
    render(<SampleLibrary onFileClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    await user.type(screen.getByRole('textbox', { name: /search/i }), 'SNARE')

    expect(screen.queryByText('kick.wav')).not.toBeInTheDocument()
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })

  it('sorts by name ascending then descending when the Name header is clicked', async () => {
    const user = userEvent.setup()
    render(<SampleLibrary onFileClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    const rowsInOrder = (): string[] =>
      screen.getAllByTestId(/^imported-file-row-/).map((row) => row.textContent ?? '')

    await user.click(screen.getByRole('columnheader', { name: /name/i }))
    const ascending = rowsInOrder()
    expect(ascending[0]).toContain('kick.wav')

    await user.click(screen.getByRole('columnheader', { name: /name/i }))
    const descending = rowsInOrder()
    expect(descending[0]).toContain('snare.wav')
  })

  it('calls onFileClick with the file path when a row is clicked', async () => {
    const onFileClick = vi.fn()
    const user = userEvent.setup()
    render(<SampleLibrary onFileClick={onFileClick} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    await user.click(screen.getByText('kick.wav'))

    expect(onFileClick).toHaveBeenCalledWith('/music/kick.wav')
  })

  it('marks rows as draggable with the file path', async () => {
    render(<SampleLibrary onFileClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())

    const row = screen.getByTestId('imported-file-row-/music/kick.wav')
    expect(row).toHaveAttribute('draggable', 'true')
  })
})
