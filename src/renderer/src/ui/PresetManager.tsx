import { useEffect, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { applyPreset } from '../presets/applyPreset'
import { reportError } from '../lib/reportError'
import { Button } from '../components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList
} from '../components/ui/combobox'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'
import SavePresetButton from './SavePresetButton'

export default function PresetManager(): React.JSX.Element {
  const presetLibraryVersion = useAppStore((state) => state.presetLibraryVersion)
  const refreshPresetLibrary = useAppStore((state) => state.refreshPresetLibrary)
  const [presetNames, setPresetNames] = useState<string[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [renameOverwrite, setRenameOverwrite] = useState<{ from: string; to: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [missingFilePaths, setMissingFilePaths] = useState<string[] | null>(null)

  useEffect(() => {
    let cancelled = false
    window.api
      .listPresets()
      .then((names) => {
        if (cancelled) return
        setPresetNames(names)
        setSelectedPreset((current) => (current && names.includes(current) ? current : null))
      })
      .catch((error: unknown) => reportError('Could not list the saved presets', error))
    return () => {
      cancelled = true
    }
  }, [presetLibraryVersion])

  const handleLoad = async (): Promise<void> => {
    if (!selectedPreset) {
      return
    }
    try {
      const preset = await window.api.readPreset(selectedPreset)
      if (!preset) {
        useAppStore.getState().pushNotice({
          kind: 'error',
          message: `The preset "${selectedPreset}" no longer exists.`
        })
        refreshPresetLibrary()
        return
      }
      const missing = await applyPreset(preset)
      if (missing.length > 0) {
        setMissingFilePaths(missing)
      }
    } catch (error) {
      reportError(`Could not load the preset "${selectedPreset}"`, error)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return
    }
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await window.api.deletePreset(target)
    } catch (error) {
      reportError(`Could not delete the preset "${target}"`, error)
    }
    refreshPresetLibrary()
  }

  // One operation in the main process (the file is moved), which refuses a name already used
  // by another preset unless the operator confirmed replacing it.
  const handleRename = async (from: string, to: string, overwrite = false): Promise<void> => {
    if (to === from) {
      return
    }
    try {
      if (!overwrite && (await window.api.listPresets()).includes(to)) {
        setRenameOverwrite({ from, to })
        return
      }
      await window.api.renamePreset(from, to, overwrite)
      setSelectedPreset(to)
    } catch (error) {
      reportError(`Could not rename the preset "${from}"`, error)
    }
    refreshPresetLibrary()
  }

  return (
    <div
      className="preset-manager flex w-full items-center gap-2 rounded-lg border border-white/10 bg-background-soft p-2"
      data-testid="preset-manager"
    >
      <Combobox items={presetNames} value={selectedPreset} onValueChange={setSelectedPreset}>
        <ComboboxInput
          className="flex-1"
          placeholder={presetNames.length === 0 ? 'No saved presets yet' : 'Select a preset…'}
        />
        <ComboboxContent>
          <ComboboxEmpty>No matching presets</ComboboxEmpty>
          <ComboboxList>
            {(name: string) => (
              <ComboboxItem key={name} value={name}>
                {name}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>

      <SavePresetButton />
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label="Load preset"
        disabled={!selectedPreset}
        onClick={() => void handleLoad()}
      >
        <FolderOpen />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Rename preset"
        disabled={!selectedPreset}
        onClick={() => setRenameTarget(selectedPreset)}
      >
        <Pencil />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Delete preset"
        disabled={!selectedPreset}
        onClick={() => setDeleteTarget(selectedPreset)}
      >
        <Trash2 />
      </Button>

      <SaveNameDialog
        open={renameTarget !== null}
        title="Rename preset"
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
        title={`A preset named "${renameOverwrite?.to}" already exists. Replace it?`}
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
        title={`Delete the preset "${deleteTarget}"?`}
        description="This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDelete()}
      />
      <ConfirmDialog
        open={missingFilePaths !== null}
        onOpenChange={(open) => !open && setMissingFilePaths(null)}
        title="Some samples could not be found and were not loaded"
        description={missingFilePaths?.join('\n')}
        alertOnly
        onConfirm={() => setMissingFilePaths(null)}
      />
    </div>
  )
}
