// The picture and video formats the audience screen can show as an ambient background, and
// the type each one is announced as. One table for the whole app, like audioFormats.ts: the
// file dialog offers these extensions, the media protocol serves these types, and the screen
// picks an <img> or a <video> element from the same table.
//
// The list is what Electron's Chromium decodes by itself, checked on Electron 39 (see the
// "Ambiance" end-to-end test). An animated GIF is a picture as far as the page is concerned:
// an <img> plays it. Not listed on purpose: .mov and .mkv, which Chromium opens or not
// depending on what is inside.
export type VisualKind = 'image' | 'video'

const FORMAT_BY_EXTENSION = new Map<string, { mimeType: string; kind: VisualKind }>([
  ['png', { mimeType: 'image/png', kind: 'image' }],
  ['jpg', { mimeType: 'image/jpeg', kind: 'image' }],
  ['jpeg', { mimeType: 'image/jpeg', kind: 'image' }],
  ['webp', { mimeType: 'image/webp', kind: 'image' }],
  ['avif', { mimeType: 'image/avif', kind: 'image' }],
  ['gif', { mimeType: 'image/gif', kind: 'image' }],
  ['mp4', { mimeType: 'video/mp4', kind: 'video' }],
  ['m4v', { mimeType: 'video/mp4', kind: 'video' }],
  ['webm', { mimeType: 'video/webm', kind: 'video' }]
])

export const VISUAL_EXTENSIONS: string[] = [...FORMAT_BY_EXTENSION.keys()]

function formatOf(filePath: string): { mimeType: string; kind: VisualKind } | null {
  const extension = filePath.split('.').pop()?.toLowerCase() ?? ''
  return FORMAT_BY_EXTENSION.get(extension) ?? null
}

/** The MIME type for a file, from its extension. Null: not a format the screen shows. */
export function visualMimeType(filePath: string): string | null {
  return formatOf(filePath)?.mimeType ?? null
}

/** Whether a file is shown as a picture or played as a video. Null: neither. */
export function visualKind(filePath: string): VisualKind | null {
  return formatOf(filePath)?.kind ?? null
}
