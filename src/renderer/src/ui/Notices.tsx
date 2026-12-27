import { useEffect } from 'react'
import { CircleAlert, Info, TriangleAlert, X } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import type { Notice, NoticeKind } from '../store/noticesSlice'
import { cn } from '../lib/utils'

// How long a notice stays on screen. An error stays until dismissed: it reports something
// that did not happen (a save, a load), and the operator may be looking at the stage.
const AUTO_DISMISS_MS: Record<NoticeKind, number | null> = {
  info: 5000,
  warning: 10000,
  error: null
}

const KIND_STYLE: Record<NoticeKind, string> = {
  info: 'border-secondary/60',
  warning: 'border-quaternary/70',
  error: 'border-destructive/80'
}

const KIND_ICON: Record<NoticeKind, React.JSX.Element> = {
  info: <Info className="size-4 flex-none text-secondary" />,
  warning: <TriangleAlert className="size-4 flex-none text-quaternary" />,
  error: <CircleAlert className="size-4 flex-none text-destructive" />
}

function NoticeItem({ notice }: { notice: Notice }): React.JSX.Element {
  const dismissNotice = useAppStore((state) => state.dismissNotice)

  // Keyed on the id: a repeated notice gets a new id (see noticesSlice), which restarts the
  // countdown instead of letting the first occurrence's timer remove the latest one.
  useEffect(() => {
    const delay = AUTO_DISMISS_MS[notice.kind]
    if (delay === null) return
    const timer = setTimeout(() => dismissNotice(notice.id), delay)
    return () => clearTimeout(timer)
  }, [notice.id, notice.kind, dismissNotice])

  return (
    <div
      // "alert" is announced immediately by assistive tech, "status" when idle.
      role={notice.kind === 'error' ? 'alert' : 'status'}
      data-testid={`notice-${notice.kind}`}
      className={cn(
        'pointer-events-auto flex items-start gap-2 rounded-md border bg-background-mute p-2.5 text-sm text-text shadow-lg select-text',
        KIND_STYLE[notice.kind]
      )}
    >
      {KIND_ICON[notice.kind]}
      <span className="min-w-0 flex-1 break-words">
        {notice.message}
        {notice.count > 1 && <span className="ml-1 text-text-muted">(×{notice.count})</span>}
      </span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dismissNotice(notice.id)}
        className="flex-none text-text-muted hover:text-text"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/**
 * The stack of messages for the operator, bottom right, above everything else. The container
 * ignores the pointer so it never blocks the controls underneath; only the notices themselves
 * are clickable.
 */
export default function Notices(): React.JSX.Element {
  const notices = useAppStore((state) => state.notices)
  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed right-3 bottom-3 z-[100] flex w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-2"
    >
      {notices.map((notice) => (
        <NoticeItem key={notice.id} notice={notice} />
      ))}
    </div>
  )
}
