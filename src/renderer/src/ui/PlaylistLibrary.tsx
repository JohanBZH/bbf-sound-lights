import { useEffect, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { Button } from '../components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '../components/ui/command'
import { cn } from '../lib/utils'
import { deckAccent } from '../lib/deckAccent'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'
import type { Channel } from '../../../shared/types/midiEvents'

export default function PlaylistLibrary(): React.JSX.Element {
  const loadQueueTracks = useAppStore((state) => state.loadQueueTracks)
  const playlistLibraryVersion = useAppStore((state) => state.playlistLibraryVersion)
  const [playlistNames, setPlaylistNames] = useState<string[]>([])
  const [selectedPlaylist, setSelectedPlaylist] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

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
      playlist.tracks.map((track) => ({ filePath: track.filePath, note: track.note })),
      selectedPlaylist
    )
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return
    }
    await window.api.deletePlaylist(deleteTarget)
    setDeleteTarget(null)
    await refreshPlaylistNames()
  }

  const handleRename = async (newName: string): Promise<void> => {
    if (!renameTarget) {
      return
    }
    setRenameTarget(null)
    if (newName === renameTarget) {
      return
    }

    const playlist = await window.api.readPlaylist(renameTarget)
    if (!playlist) {
      return
    }
    await window.api.writePlaylist(newName, playlist)
    await window.api.deletePlaylist(renameTarget)
    setSelectedPlaylist(newName)
    await refreshPlaylistNames()
  }

  return (
    <div className="playlist-library flex h-full w-full flex-col gap-3 overflow-hidden rounded-lg border border-white/10 bg-background-soft p-3">
      <Command className="flex-1 overflow-hidden bg-transparent text-inherit">
        <CommandInput placeholder="Search playlists…" />
        <CommandList className="max-h-none flex-1 overflow-y-auto">
          <CommandEmpty>No saved playlists yet</CommandEmpty>
          {playlistNames.map((playlistName) => (
            <CommandItem
              key={playlistName}
              value={playlistName}
              data-testid={`playlist-row-${playlistName}`}
              onSelect={() => setSelectedPlaylist(playlistName)}
              className={cn(
                'justify-between',
                selectedPlaylist === playlistName && 'bg-white/10 ring-1 ring-primary/50'
              )}
            >
              <span className="flex-1 truncate">{playlistName}</span>
              <button
                type="button"
                aria-label={`Edit ${playlistName}`}
                data-testid={`playlist-row-${playlistName}-edit`}
                onClick={(event) => {
                  event.stopPropagation()
                  setRenameTarget(playlistName)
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
                  setDeleteTarget(playlistName)
                }}
                className="text-text-muted hover:text-text"
              >
                <Trash2 className="size-3.5" />
              </button>
            </CommandItem>
          ))}
        </CommandList>
      </Command>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          className={cn('flex-1', deckAccent(1).buttonClass)}
          disabled={!selectedPlaylist}
          onClick={() => void handleLoad(1)}
        >
          <FolderOpen />
          Load into Deck A
        </Button>
        <Button
          type="button"
          className={cn('flex-1', deckAccent(2).buttonClass)}
          disabled={!selectedPlaylist}
          onClick={() => void handleLoad(2)}
        >
          <FolderOpen />
          Load into Deck B
        </Button>
      </div>

      <SaveNameDialog
        open={renameTarget !== null}
        onSave={(name) => void handleRename(name)}
        onCancel={() => setRenameTarget(null)}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete the playlist "${deleteTarget}"?`}
        description="This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
