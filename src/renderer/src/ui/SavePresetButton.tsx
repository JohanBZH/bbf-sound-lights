import { useState } from 'react'
import { Save } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { buildPresetFromState } from '../presets/buildPresetFromState'
import { Button } from '../components/ui/button'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'

export default function SavePresetButton(): React.JSX.Element {
  const pads = useAppStore((state) => state.pads)
  const mixer = useAppStore((state) => state.mixer)
  const refreshPresetLibrary = useAppStore((state) => state.refreshPresetLibrary)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [overwriteName, setOverwriteName] = useState<string | null>(null)

  const writeAndRefresh = async (name: string): Promise<void> => {
    const preset = buildPresetFromState(pads, mixer)
    await window.api.writePreset(name, preset)
    refreshPresetLibrary()
  }

  const handleSave = async (name: string): Promise<void> => {
    const existingNames = await window.api.listPresets()
    if (existingNames.includes(name)) {
      setOverwriteName(name)
      return
    }
    await writeAndRefresh(name)
    setDialogOpen(false)
  }

  return (
    <>
      <Button type="button" size="sm" onClick={() => setDialogOpen(true)}>
        <Save />
        Save preset
      </Button>
      <SaveNameDialog
        open={dialogOpen}
        onSave={(name) => void handleSave(name)}
        onCancel={() => setDialogOpen(false)}
      />
      <ConfirmDialog
        open={overwriteName !== null}
        onOpenChange={(open) => !open && setOverwriteName(null)}
        title={`A preset named "${overwriteName}" already exists. Overwrite it?`}
        confirmLabel="Overwrite"
        destructive
        onConfirm={() => {
          if (overwriteName) void writeAndRefresh(overwriteName)
          setOverwriteName(null)
          setDialogOpen(false)
        }}
      />
    </>
  )
}
