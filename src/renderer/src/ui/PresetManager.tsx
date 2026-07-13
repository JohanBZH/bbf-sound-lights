import { useEffect, useState } from 'react'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { applyPreset } from '../presets/applyPreset'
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

export default function PresetManager(): React.JSX.Element {
  const presetLibraryVersion = useAppStore((state) => state.presetLibraryVersion)
  const refreshPresetLibrary = useAppStore((state) => state.refreshPresetLibrary)
  const [presetNames, setPresetNames] = useState<string[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [missingFilePaths, setMissingFilePaths] = useState<string[] | null>(null)

  useEffect(() => {
    window.api.listPresets().then((names) => {
      setPresetNames(names)
      setSelectedPreset((current) => (current && names.includes(current) ? current : null))
    })
  }, [presetLibraryVersion])

  const handleLoad = async (): Promise<void> => {
    if (!selectedPreset) {
      return
    }
    const preset = await window.api.readPreset(selectedPreset)
    if (!preset) {
      return
    }
    const missing = await applyPreset(preset)
    if (missing.length > 0) {
      setMissingFilePaths(missing)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return
    }
    await window.api.deletePreset(deleteTarget)
    setDeleteTarget(null)
    refreshPresetLibrary()
  }

  const handleRename = async (newName: string): Promise<void> => {
    if (!renameTarget) {
      return
    }
    setRenameTarget(null)
    if (newName === renameTarget) {
      return
    }
    const preset = await window.api.readPreset(renameTarget)
    if (!preset) {
      return
    }
    await window.api.writePreset(newName, preset)
    await window.api.deletePreset(renameTarget)
    setSelectedPreset(newName)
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
        onSave={(name) => void handleRename(name)}
        onCancel={() => setRenameTarget(null)}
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
