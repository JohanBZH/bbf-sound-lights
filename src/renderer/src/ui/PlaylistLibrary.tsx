import { useEffect, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import type { Channel } from '../../../shared/types/midiEvents'

export default function PlaylistLibrary(): React.JSX.Element {
  const loadQueueTracks = useAppStore((state) => state.loadQueueTracks)
  const playlistLibraryVersion = useAppStore((state) => state.playlistLibraryVersion)
  const [playlistNames, setPlaylistNames] = useState<string[]>([])
  const [selectedPlaylist, setSelectedPlaylist] = useState<string | null>(null)
  const [editingPlaylist, setEditingPlaylist] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')

  const refreshPlaylistNames = async (): Promise<void> => {
    const names = await window.api.listPlaylists()
    setPlaylistNames(names)
    setSelectedPlaylist((current) => (current && names.includes(current) ? current : null))
  }

  useEffect(() => {
    window.api.listPlaylists().then((names) => {
      setPlaylistNames(names)
    })
  }, [playlistLibraryVersion])

  const handleLoad = async (channel: Channel): Promise<void> => {
    if (!selectedPlaylist) {
      return
    }

    const playlist = await window.api.readPlaylist(selectedPlaylist)
    if (!playlist) {
      return
    }

    loadQueueTracks(
      channel,
      playlist.tracks.map((track) => ({ filePath: track.filePath }))
    )
  }

  const deletePlaylistByName = async (playlistName: string): Promise<void> => {
    const confirmed = window.confirm(`Delete the playlist "${playlistName}"? This can't be undone.`)
    if (!confirmed) {
      return
    }

    await window.api.deletePlaylist(playlistName)
    await refreshPlaylistNames()
  }

  const startEditing = (playlistName: string): void => {
    setEditingPlaylist(playlistName)
    setDraftName(playlistName)
  }

  const commitRename = async (oldName: string): Promise<void> => {
    const trimmed = draftName.trim()
    setEditingPlaylist(null)
    if (!trimmed || trimmed === oldName) {
      return
    }

    const playlist = await window.api.readPlaylist(oldName)
    if (!playlist) {
      return
    }
    await window.api.writePlaylist(trimmed, playlist)
    await window.api.deletePlaylist(oldName)
    await refreshPlaylistNames()
  }

  return (
    <div className="playlist-library flex h-full w-full flex-col gap-3 overflow-hidden rounded-lg border border-white/10 bg-background-soft p-3">
      <div className="flex-1 overflow-auto">
        {playlistNames.length === 0 ? (
          <p className="text-sm text-text-muted">No saved playlists yet</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {playlistNames.map((playlistName) => (
              <li
                key={playlistName}
                data-testid={`playlist-row-${playlistName}`}
                onClick={() => setSelectedPlaylist(playlistName)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-sm hover:bg-white/10',
                  selectedPlaylist === playlistName && 'bg-white/10 ring-1 ring-primary/50'
                )}
              >
                {editingPlaylist === playlistName ? (
                  <input
                    autoFocus
                    value={draftName}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => setDraftName(event.target.value)}
                    onBlur={() => void commitRename(playlistName)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        void commitRename(playlistName)
                      } else if (event.key === 'Escape') {
                        setEditingPlaylist(null)
                      }
                    }}
                    className="flex-1 rounded border border-white/15 bg-transparent px-1 text-sm outline-none"
                  />
                ) : (
                  <span className="flex-1">{playlistName}</span>
                )}
                <button
                  type="button"
                  aria-label={`Edit ${playlistName}`}
                  data-testid={`playlist-row-${playlistName}-edit`}
                  onClick={(event) => {
                    event.stopPropagation()
                    startEditing(playlistName)
                  }}
                  className="text-text-muted hover:text-text"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${playlistName}`}
                  data-testid={`playlist-row-${playlistName}-delete`}
                  onClick={(event) => {
                    event.stopPropagation()
                    void deletePlaylistByName(playlistName)
                  }}
                  className="text-text-muted hover:text-text"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={!selectedPlaylist}
          onClick={() => void handleLoad(1)}
        >
          <FolderOpen />
          Load into Deck A
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!selectedPlaylist}
          onClick={() => void handleLoad(2)}
        >
          <FolderOpen />
          Load into Deck B
        </Button>
      </div>
    </div>
  )
}
