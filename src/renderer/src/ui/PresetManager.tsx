import { useEffect, useState } from 'react'
import { Save, FolderOpen } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { buildPresetFromState } from '../presets/buildPresetFromState'
import { applyPreset } from '../presets/applyPreset'
import { Button } from '../components/ui/button'

export default function PresetManager(): React.JSX.Element {
  const pads = useAppStore((state) => state.pads)
  const mixer = useAppStore((state) => state.mixer)
  const [name, setName] = useState('')
  const [presetNames, setPresetNames] = useState<string[]>([])
  const [selectedPreset, setSelectedPreset] = useState('')

  const refreshPresetNames = async (): Promise<void> => {
    const names = await window.api.listPresets()
    setPresetNames(names)
    setSelectedPreset((current) => (names.includes(current) ? current : (names[0] ?? '')))
  }

  useEffect(() => {
    window.api.listPresets().then((names) => {
      setPresetNames(names)
      setSelectedPreset((current) => (names.includes(current) ? current : (names[0] ?? '')))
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

  return (
    <div className="preset-manager flex w-full flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-background-soft p-3">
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

      <select
        aria-label="Load preset"
        value={selectedPreset}
        onChange={(event) => setSelectedPreset(event.target.value)}
        className="rounded-md border border-white/15 bg-transparent px-2 py-1.5 text-sm"
      >
        {presetNames.map((presetName) => (
          <option key={presetName} value={presetName}>
            {presetName}
          </option>
        ))}
      </select>
      <Button type="button" variant="secondary" onClick={() => void handleLoad()}>
        <FolderOpen />
        Load Preset
      </Button>
    </div>
  )
}
