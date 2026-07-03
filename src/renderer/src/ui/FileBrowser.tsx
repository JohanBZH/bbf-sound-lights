import { useEffect, useState } from 'react'
import type { DirEntry } from '../../../shared/types/ipc'
import './FileBrowser.css'

const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.flac', '.ogg']

function isAudioFile(name: string): boolean {
  const lower = name.toLowerCase()
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, '')
  const lastSlash = trimmed.lastIndexOf('/')
  return lastSlash > 0 ? trimmed.slice(0, lastSlash) : '/'
}

interface FileBrowserProps {
  onFileClick: (filePath: string) => void
}

export default function FileBrowser({ onFileClick }: FileBrowserProps): React.JSX.Element {
  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const [entries, setEntries] = useState<DirEntry[]>([])

  useEffect(() => {
    window.api.getHomeDirectory().then(setCurrentPath)
  }, [])

  useEffect(() => {
    if (currentPath === null) {
      return
    }
    window.api.listDirectory(currentPath).then(setEntries)
  }, [currentPath])

  if (currentPath === null) {
    return <div className="file-browser">Loading…</div>
  }

  const directories = entries.filter((entry) => entry.isDirectory)
  const audioFiles = entries.filter((entry) => !entry.isDirectory && isAudioFile(entry.name))

  return (
    <div className="file-browser">
      <div className="file-browser-toolbar">
        <button type="button" onClick={() => setCurrentPath(parentPath(currentPath))}>
          Up
        </button>
        <span className="file-browser-path">{currentPath}</span>
      </div>
      <ul className="file-browser-list">
        {directories.map((dir) => (
          <li
            key={dir.path}
            className="file-browser-row file-browser-row-dir"
            onClick={() => setCurrentPath(dir.path)}
          >
            {dir.name}
          </li>
        ))}
        {audioFiles.map((file) => (
          <li
            key={file.path}
            className="file-browser-row file-browser-row-file"
            data-testid={`file-row-${file.path}`}
            draggable
            onDragStart={(event) => event.dataTransfer.setData('text/plain', file.path)}
            onClick={() => onFileClick(file.path)}
          >
            {file.name}
          </li>
        ))}
      </ul>
    </div>
  )
}
