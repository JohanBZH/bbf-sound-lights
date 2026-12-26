import { writeQueueTrackDrag } from '../lib/trackDrag'
import type { Channel } from '../../../shared/types/midiEvents'

// Test support. jsdom has no DataTransfer (and no DragEvent), so drag-and-drop tests need a
// stand-in. This one keeps the parts of the contract the app relies on: data kept per type,
// '' for a type that was not set, and `types` listing what the drag holds, with 'Files' when
// it carries files from the operating system.
export class FakeDataTransfer {
  private readonly data = new Map<string, string>()
  files: File[]
  effectAllowed = 'uninitialized'
  dropEffect = 'none'

  constructor(init: { data?: Record<string, string>; files?: File[] } = {}) {
    this.files = init.files ?? []
    for (const [type, value] of Object.entries(init.data ?? {})) {
      this.setData(type, value)
    }
  }

  get types(): string[] {
    return [...(this.files.length > 0 ? ['Files'] : []), ...this.data.keys()]
  }

  setData(type: string, value: string): void {
    this.data.set(type, value)
  }

  getData(type: string): string {
    return this.data.get(type) ?? ''
  }
}

/** A fake where the app expects the real thing. */
export const asDataTransfer = (fake: FakeDataTransfer): DataTransfer =>
  fake as unknown as DataTransfer

/** What a target receives when this queue row was dragged, written by the app's own code. */
export function queueRowDrag(
  channel: Channel,
  trackId: string,
  filePath: string
): FakeDataTransfer {
  const fake = new FakeDataTransfer()
  writeQueueTrackDrag(asDataTransfer(fake), { channel, trackId }, filePath)
  return fake
}

/**
 * Sends a drag event the way a browser would, with the pointer position the drop targets
 * read. (Testing Library's fireEvent builds drag events from a plain Event here, which has
 * no pointer position.)
 */
export function fireDrag(
  type: 'dragstart' | 'dragover' | 'dragleave' | 'drop',
  target: Element,
  dataTransfer: FakeDataTransfer,
  init: { clientY?: number; relatedTarget?: Element | null } = {}
): boolean {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY: init.clientY ?? 0,
    relatedTarget: init.relatedTarget ?? null
  })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  return target.dispatchEvent(event)
}
