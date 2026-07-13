import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Button } from '../components/ui/button'

interface SaveNameDialogProps {
  open: boolean
  onSave: (name: string) => void
  onCancel: () => void
}

export default function SaveNameDialog({
  open,
  onSave,
  onCancel
}: SaveNameDialogProps): React.JSX.Element {
  const [name, setName] = useState('')

  const handleSave = (): void => {
    const trimmed = name.trim()
    if (!trimmed) {
      return
    }
    onSave(trimmed)
    setName('')
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onCancel()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Save as…</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          placeholder="Name…"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              handleSave()
            }
          }}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
