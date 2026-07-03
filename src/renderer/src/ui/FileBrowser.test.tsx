// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import FileBrowser from './FileBrowser'
import type { DirEntry } from '../../../shared/types/ipc'

afterEach(cleanup)

const homeEntries: DirEntry[] = [
  { name: 'Music', path: '/home/user/Music', isDirectory: true },
  { name: 'kick.wav', path: '/home/user/kick.wav', isDirectory: false },
  { name: 'notes.txt', path: '/home/user/notes.txt', isDirectory: false },
  { name: 'song.mp3', path: '/home/user/song.mp3', isDirectory: false }
]

beforeEach(() => {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      getHomeDirectory: vi.fn(() => Promise.resolve('/home/user')),
      listDirectory: vi.fn((dirPath?: string) => {
        if (dirPath === '/home/user/Music') {
          return Promise.resolve([{ name: 'kit', path: '/home/user/Music/kit', isDirectory: true }])
        }
        return Promise.resolve(homeEntries)
      })
    }
  })
})

describe('FileBrowser', () => {
  it('lists directories and audio files from the home directory on mount', async () => {
    render(<FileBrowser onFileClick={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('Music')).toBeInTheDocument())
    expect(screen.getByText('kick.wav')).toBeInTheDocument()
    expect(screen.getByText('song.mp3')).toBeInTheDocument()
  })

  it('hides non-audio files', async () => {
    render(<FileBrowser onFileClick={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('Music')).toBeInTheDocument())
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument()
  })

  it('navigates into a directory on click', async () => {
    const user = userEvent.setup()
    render(<FileBrowser onFileClick={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('Music')).toBeInTheDocument())
    await user.click(screen.getByText('Music'))

    await waitFor(() => expect(screen.getByText('kit')).toBeInTheDocument())
  })

  it('calls onFileClick with the file path when an audio file row is clicked', async () => {
    const onFileClick = vi.fn()
    const user = userEvent.setup()
    render(<FileBrowser onFileClick={onFileClick} />)

    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())
    await user.click(screen.getByText('kick.wav'))

    expect(onFileClick).toHaveBeenCalledWith('/home/user/kick.wav')
  })

  it('marks audio file rows as draggable with the file path', async () => {
    render(<FileBrowser onFileClick={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('kick.wav')).toBeInTheDocument())
    const row = screen.getByTestId('file-row-/home/user/kick.wav')
    expect(row).toHaveAttribute('draggable', 'true')
  })
})
