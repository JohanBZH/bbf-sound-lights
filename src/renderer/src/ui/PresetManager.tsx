import { useEffect, useState } from 'react'
import { Save, FolderOpen, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { buildPresetFromState } from '../presets/buildPresetFromState'
import { applyPreset } from '../presets/applyPreset'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'

export default function PresetManager(): React.JSX.Element {
  const pads = useAppStore((state) => state.pads)
  const mixer = useAppStore((state) => state.mixer)
  const [name, setName] = useState('')
  const [presetNames, setPresetNames] = useState<string[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)

  const refreshPresetNames = async (): Promise<void> => {
    const names = await window.api.listPresets()
    setPresetNames(names)
    setSelectedPreset((current) => (current && names.includes(current) ? current : null))
  }

  useEffect(() => {
    window.api.listPresets().then((names) => {
      setPresetNames(names)
    })
  }, [])

  const handleSave = async (): Promise<void> => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      return
    }

    const existingNames = await window.api.listPresets()
    if (existingNames.includes(trimmedName)) {
      const confirmed = window.confirm(
        `A preset named "${trimmedName}" already exists. Overwrite it?`
      )
      if (!confirmed) {
        return
      }
    }

    const preset = buildPresetFromState(pads, mixer)
    await window.api.writePreset(trimmedName, preset)
    await refreshPresetNames()
  }

  const handleLoad = async (): Promise<void> => {
    if (!selectedPreset) {
      return
    }

    const preset = await window.api.readPreset(selectedPreset)
    if (!preset) {
      return
    }

    const missingFilePaths = await applyPreset(preset)
    if (missingFilePaths.length > 0) {
      window.alert(
        `Some samples could not be found and were not loaded:\n${missingFilePaths.join('\n')}`
      )
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!selectedPreset) {
      return
    }

    const confirmed = window.confirm(`Delete the preset "${selectedPreset}"? This can't be undone.`)
    if (!confirmed) {
      return
    }

    await window.api.deletePreset(selectedPreset)
    await refreshPresetNames()
  }

  return (
    <div className="preset-manager flex w-full flex-col gap-3 rounded-lg border border-white/10 bg-background-soft p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label="Preset name"
          placeholder="Preset name…"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="flex-1 rounded-md border border-white/15 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        />
        <Button type="button" onClick={() => void handleSave()}>
          <Save />
          Save Preset
        </Button>
      </div>

      {presetNames.length === 0 ? (
        <p className="text-sm text-text-muted">No saved presets yet</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {presetNames.map((presetName) => (
            <li
              key={presetName}
              data-testid={`preset-row-${presetName}`}
              onClick={() => setSelectedPreset(presetName)}
              className={cn(
                'cursor-pointer rounded-md px-2 py-1 text-sm hover:bg-white/10',
                selectedPreset === presetName && 'bg-white/10 ring-1 ring-primary/50'
              )}
            >
              {presetName}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={!selectedPreset}
          onClick={() => void handleLoad()}
        >
          <FolderOpen />
          Load Preset
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!selectedPreset}
          onClick={() => void handleDelete()}
        >
          <Trash2 />
          Delete Preset
        </Button>
      </div>
    </div>
  )
}
