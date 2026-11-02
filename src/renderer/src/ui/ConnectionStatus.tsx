import { CheckCircle2, XCircle } from 'lucide-react'
import { useAppStore } from '../store/appStore'

// FR27 (Epic 5): icon only, to free the top row for the live level readout. The text moved to a
// tooltip (title) and to the accessible name, so screen readers and tests still get it.
export default function ConnectionStatus(): React.JSX.Element {
  const status = useAppStore((state) => state.midiConnection.status)
  const connected = status === 'connected'
  const label = connected ? 'Deck on' : 'Failed to connect deck'

  return (
    <div
      role="status"
      aria-label={label}
      title={label}
      className="flex w-fit flex-none items-center rounded-lg border border-white/10 bg-background-soft p-2"
      data-testid="connection-status"
    >
      {connected ? (
        <CheckCircle2 aria-hidden="true" className="text-green-500" />
      ) : (
        <XCircle aria-hidden="true" className="text-red-500" />
      )}
    </div>
  )
}
