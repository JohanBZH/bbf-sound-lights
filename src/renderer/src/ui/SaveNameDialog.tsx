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
import { entryNameError } from '../../../shared/entryName'

interface SaveNameDialogProps {
  open: boolean
  onSave: (name: string) => void
  onCancel: () => void
  title?: string
  confirmLabel?: string
  // What the field starts with each time the dialog opens: the current name when there is
  // one, so that keeping it is one key press and changing it is just typing over it.
  initialName?: string
  // A line under the field saying what saving under the name typed so far will do.
  describe?: (name: string) => string | null
}

type NameFormProps = Omit<SaveNameDialogProps, 'open' | 'title'>

// Mounted by Radix only while the dialog is open, so its state starts fresh on every open:
// no name left over from the previous use, no stale validation message.
function NameForm({
  onSave,
  onCancel,
  confirmLabel,
  initialName,
  describe
}: NameFormProps): React.JSX.Element {
  const [name, setName] = useState(initialName ?? '')
  const [submitted, setSubmitted] = useState(false)

  const trimmed = name.trim()
  // The same rule the main process enforces (shared/entryName.ts), checked here first so the
  // reason is shown next to the field instead of coming back as a failed save.
  const problem = entryNameError(trimmed)
  const hint = problem === null ? (describe?.(trimmed) ?? null) : null

  const handleSave = (): void => {
    setSubmitted(true)
    if (problem === null) {
      onSave(trimmed)
    }
  }

  return (
    <>
      <Input
        autoFocus
        placeholder="Name…"
        value={name}
        aria-invalid={submitted && problem !== null}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            handleSave()
          }
        }}
      />
      {submitted && problem !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : (
        hint && (
          <p className="text-xs text-muted-foreground" data-testid="save-name-hint">
            {hint}
          </p>
        )
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" onClick={handleSave}>
          {confirmLabel ?? 'Save'}
        </Button>
      </DialogFooter>
    </>
  )
}

export default function SaveNameDialog({
  open,
  title,
  onCancel,
  ...form
}: SaveNameDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onCancel()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title ?? 'Save as…'}</DialogTitle>
        </DialogHeader>
        <NameForm onCancel={onCancel} {...form} />
      </DialogContent>
    </Dialog>
  )
}
