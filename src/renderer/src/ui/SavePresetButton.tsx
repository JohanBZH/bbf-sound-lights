import { useState } from 'react'
import { Save } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { buildPresetFromState } from '../presets/buildPresetFromState'
import { reportError } from '../lib/reportError'
import { Button } from '../components/ui/button'
import SaveNameDialog from './SaveNameDialog'
import ConfirmDialog from './ConfirmDialog'

export default function SavePresetButton(): React.JSX.Element {
  const pads = useAppStore((state) => state.pads)
  const mixer = useAppStore((state) => state.mixer)
  const refreshPresetLibrary = useAppStore((state) => state.refreshPresetLibrary)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [overwriteName, setOverwriteName] = useState<string | null>(null)

  // A failed save is reported and leaves the dialog open, so the name is not lost.
  const handleSave = async (name: string, overwrite = false): Promise<void> => {
    try {
      if (!overwrite && (await window.api.listPresets()).includes(name)) {
        setOverwriteName(name)
        return
      }
      await window.api.writePreset(name, buildPresetFromState(pads, mixer))
      refreshPresetLibrary()
      setDialogOpen(false)
    } catch (error) {
      reportError('Could not save the preset', error)
    }
  }

  return (
    <>
      {/* Icon only, like its neighbours in the preset panel: the name is for assistive
          technology and for the tooltip. */}
      <Button
        type="button"
        size="icon"
        aria-label="Save preset"
        title="Save the pads and the mixer as a preset"
        onClick={() => setDialogOpen(true)}
        data-testid="save-preset"
      >
        <Save />
      </Button>
      <SaveNameDialog
        open={dialogOpen}
        title="Save preset"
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
          if (overwriteName) void handleSave(overwriteName, true)
          setOverwriteName(null)
        }}
      />
    </>
  )
}
