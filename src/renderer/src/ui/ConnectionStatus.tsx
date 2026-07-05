import { CheckCircle2, XCircle } from 'lucide-react'
import { useAppStore } from '../store/appStore'

export default function ConnectionStatus(): React.JSX.Element {
  const status = useAppStore((state) => state.midiConnection.status)
  const connected = status === 'connected'

  return (
    <div
      className="flex w-fit items-center gap-2 rounded-lg border border-white/10 bg-background-soft px-3 py-2 text-sm"
      data-testid="connection-status"
    >
      {connected ? (
        <>
          <CheckCircle2 className="text-green-500" />
          <span>Deck on</span>
        </>
      ) : (
        <>
          <XCircle className="text-red-500" />
          <span>Failed to connect deck</span>
        </>
      )}
    </div>
  )
}
