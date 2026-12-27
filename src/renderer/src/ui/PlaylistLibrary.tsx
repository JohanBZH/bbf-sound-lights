import { useEffect, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  deleteSavedPlaylist,
  loadPlaylistIntoDeck,
  renameSavedPlaylist
} from '../playlist/playlistController'
import { reportError } from '../lib/reportError'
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
  const playlistLibraryVersion = useAppStore((state) => state.playlistLibraryVersion)
  const [playlistNames, setPlaylistNames] = useState<string[]>([])
  const [selectedPlaylist, setSelectedPlaylist] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [renameOverwrite, setRenameOverwrite] = useState<{ from: string; to: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  // The one place the list is fetched. Every save, rename and delete (here or in a playlist
  // panel) bumps playlistLibraryVersion, so this also runs after each of them.
  useEffect(() => {
    let cancelled = false
    window.api
      .listPlaylists()
      .then((names) => {
        if (cancelled) return
        setPlaylistNames(names)
        setSelectedPlaylist((current) => (current && names.includes(current) ? current : null))
      })
      .catch((error: unknown) => reportError('Could not list the saved playlists', error))
    return () => {
      cancelled = true
    }
  }, [playlistLibraryVersion])

  const handleLoad = async (channel: Channel): Promise<void> => {
    if (selectedPlaylist) {
      await loadPlaylistIntoDeck(channel, selectedPlaylist)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return
    }
    const target = deleteTarget
    setDeleteTarget(null)
    await deleteSavedPlaylist(target)
  }

  // A rename is one operation in the main process (the file is moved), not "write a copy,
  // then delete the original": nothing is lost if it fails halfway, and a name already used
  // by another playlist is refused unless the operator confirms replacing it.
  const handleRename = async (from: string, to: string, overwrite = false): Promise<void> => {
    const outcome = await renameSavedPlaylist(from, to, overwrite)
    if (outcome === 'name-taken') {
      setRenameOverwrite({ from, to })
    } else if (outcome === 'renamed') {
      setSelectedPlaylist((current) => (current === from ? to : current))
    }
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
        title="Rename playlist"
        confirmLabel="Rename"
        initialName={renameTarget ?? ''}
        onSave={(name) => {
          const from = renameTarget
          setRenameTarget(null)
          if (from) void handleRename(from, name)
        }}
        onCancel={() => setRenameTarget(null)}
      />
      <ConfirmDialog
        open={renameOverwrite !== null}
        onOpenChange={(open) => !open && setRenameOverwrite(null)}
        title={`A playlist named "${renameOverwrite?.to}" already exists. Replace it?`}
        description={`"${renameOverwrite?.to}" will be lost.`}
        confirmLabel="Replace"
        destructive
        onConfirm={() => {
          const pending = renameOverwrite
          setRenameOverwrite(null)
          if (pending) void handleRename(pending.from, pending.to, true)
        }}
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
