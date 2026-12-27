import { useAppStore } from '../store/appStore'
import ConfirmDialog from './ConfirmDialog'

// FR19: pop-up when the meter falls back from the chosen device (USB) to the other one.
export default function FallbackWarning(): React.JSX.Element {
  const message = useAppStore((state) => state.soundcheck.fallbackWarning)
  const dismiss = useAppStore((state) => state.dismissFallbackWarning)

  return (
    <ConfirmDialog
      open={message !== null}
      onOpenChange={(open) => !open && dismiss()}
      title="Microphone fallback"
      description={message ?? undefined}
      alertOnly
      onConfirm={dismiss}
    />
  )
}
