import { useRef, useState } from 'react'
import { cn } from '../lib/utils'
import { clampHeight } from '../lib/clampHeight'

// One press of an arrow key on the handle.
const KEY_STEP_PX = 24

/**
 * A block whose height the operator sets by dragging the bar under it (or with the arrow
 * keys, the bar focused). The height lives with the caller, so it survives the block being
 * taken off screen and put back.
 */
export default function ResizablePane({
  height,
  onHeightChange,
  onHeightCommit,
  minHeight,
  reserved,
  label,
  children
}: {
  height: number
  onHeightChange: (height: number) => void
  // Called once the operator is done: when a drag that changed the height ends, and after
  // each arrow key. The place to save the height, which a drag changes many times a second.
  onHeightCommit?: (height: number) => void
  minHeight: number
  // What must stay for everything else in the same column, in pixels: the pane never grows
  // past the column's height minus this.
  reserved: number
  // Names the bar for assistive technology: "Height of the lights".
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  const pane = useRef<HTMLDivElement>(null)
  // Where the drag started: the pointer's position and the height at that moment. The new
  // height is always computed from these two, never from the previous move, so rounding does
  // not add up and the bar stays under the pointer.
  const drag = useRef<{ pointerY: number; height: number; latest: number | null } | null>(null)
  const [dragging, setDragging] = useState(false)

  const limit = (wanted: number): number => {
    const column = pane.current?.parentElement?.clientHeight
    const max = column === undefined ? Infinity : column - reserved
    return clampHeight(wanted, minHeight, max)
  }

  const endDrag = (): void => {
    const latest = drag.current?.latest ?? null
    drag.current = null
    setDragging(false)
    // A press and release without a move changed nothing: nothing to report.
    if (latest !== null) onHeightCommit?.(latest)
  }

  return (
    <>
      <div
        ref={pane}
        // While the bar is dragged the content must not see the pointer. A page in a frame
        // is another document: once the pointer is over it, the moves would go to that page
        // and the drag would stall as soon as the bar is dragged upwards.
        className={cn('flex min-h-0 flex-none flex-col', dragging && 'pointer-events-none')}
        // The maximum also holds when the window itself gets smaller.
        style={{ height, maxHeight: `calc(100% - ${reserved}px)` }}
        data-testid="resizable-pane"
      >
        {children}
      </div>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={label}
        aria-valuenow={height}
        aria-valuemin={minHeight}
        tabIndex={0}
        title="Drag to change the height"
        className={cn(
          // The negative margin takes back most of the column's gap on both sides: the bar sits
          // between two blocks, it is not a block of its own.
          'group -my-2 flex h-3 flex-none cursor-row-resize touch-none items-center justify-center rounded-sm outline-none',
          'hover:bg-white/10 focus-visible:bg-white/10',
          dragging && 'bg-white/15'
        )}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          // From here every move and the release come to the bar, wherever the pointer goes.
          event.currentTarget.setPointerCapture(event.pointerId)
          // The height on screen, which is the one the bar sits under: it is smaller than the
          // height asked for when the window is too small to give it.
          drag.current = {
            pointerY: event.clientY,
            height: pane.current?.offsetHeight || height,
            latest: null
          }
          setDragging(true)
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const next = limit(drag.current.height + event.clientY - drag.current.pointerY)
          drag.current.latest = next
          onHeightChange(next)
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const next = limit(height + (event.key === 'ArrowDown' ? KEY_STEP_PX : -KEY_STEP_PX))
          onHeightChange(next)
          onHeightCommit?.(next)
        }}
        data-testid="resize-handle"
      >
        <span
          aria-hidden="true"
          className="h-0.5 w-10 rounded-full bg-white/25 group-hover:bg-white/50"
        />
      </div>
    </>
  )
}
