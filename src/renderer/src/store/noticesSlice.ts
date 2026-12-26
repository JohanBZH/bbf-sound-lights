// Messages for the operator: something failed, or something needs attention. This is the one
// place every part of the app reports to (see lib/reportError.ts), instead of each component
// inventing its own way to show (or, more often, not show) a failure.

export type NoticeKind = 'error' | 'warning' | 'info'

export interface Notice {
  id: number
  kind: NoticeKind
  message: string
  // Notices with the same key describe the same ongoing problem: a new one replaces the old
  // one and bumps `count`, so a failure that repeats (a drive unplugged mid-playlist, a
  // device that keeps failing to open) shows as one line, not as a growing stack.
  key: string
  count: number
}

export interface NoticeInput {
  kind: NoticeKind
  message: string
  key?: string
}

export interface NoticesSlice {
  notices: Notice[]
  pushNotice: (notice: NoticeInput) => void
  dismissNotice: (id: number) => void
  /** Removes the notice with this key, if any: the problem it described is over. */
  clearNotice: (key: string) => void
}

// Oldest notices are dropped beyond this: the stack must never cover the controls.
export const MAX_NOTICES = 4

let nextNoticeId = 1

type SliceSet = (
  partial: Partial<NoticesSlice> | ((state: NoticesSlice) => Partial<NoticesSlice>)
) => void

export function createNoticesSlice(set: SliceSet): NoticesSlice {
  return {
    notices: [],
    pushNotice: ({ kind, message, key }) =>
      set((state) => {
        const noticeKey = key ?? `${kind}:${message}`
        const previous = state.notices.find((notice) => notice.key === noticeKey)
        const notice: Notice = {
          id: nextNoticeId++,
          kind,
          message,
          key: noticeKey,
          count: (previous?.count ?? 0) + 1
        }
        const others = state.notices.filter((existing) => existing.key !== noticeKey)
        return { notices: [...others, notice].slice(-MAX_NOTICES) }
      }),
    dismissNotice: (id) =>
      set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) })),
    clearNotice: (key) =>
      set((state) =>
        state.notices.some((notice) => notice.key === key)
          ? { notices: state.notices.filter((notice) => notice.key !== key) }
          : {}
      )
  }
}
