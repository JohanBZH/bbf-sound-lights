import { useState } from 'react'
import { Save } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { buildPresetFromState } from '../presets/buildPresetFromState'
import { Button } from '../components/ui/button'

export default function PresetManager(): React.JSX.Element {
  const pads = useAppStore((state) => state.pads)
  const mixer = useAppStore((state) => state.mixer)
  const [name, setName] = useState('')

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
  }

  return (
    <div className="preset-manager flex w-full items-center gap-2 rounded-lg border border-white/10 bg-background-soft p-3">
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
  )
}
