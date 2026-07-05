import { useState } from 'react'
import { Check, X } from 'lucide-react'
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
}: SaveNameDialogProps): React.JSX.Element | null {
  const [name, setName] = useState('')

  if (!open) {
    return null
  }

  const handleSave = (): void => {
    const trimmed = name.trim()
    if (!trimmed) {
      return
    }
    onSave(trimmed)
    setName('')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="flex w-80 flex-col gap-3 rounded-lg border border-white/10 bg-background-soft p-4">
        <input
          type="text"
          autoFocus
          placeholder="Name…"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              handleSave()
            } else if (event.key === 'Escape') {
              onCancel()
            }
          }}
          className="rounded-md border border-white/15 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            <X />
            Cancel
          </Button>
          <Button type="button" onClick={handleSave}>
            <Check />
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}
