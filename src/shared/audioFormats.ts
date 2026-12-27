// The audio formats the app opens, and the type each one is announced as to an <audio>
// element. One table for the whole app: the file dialog offers these extensions and the media
// protocol serves these types, so "a file the dialog offers" and "a file a deck can play"
// cannot drift apart.
//
// A Map and not a plain object: an object also answers for names it inherits ("constructor",
// "toString"), and a file can be called anything.
const MIME_TYPE_BY_EXTENSION = new Map([
  ['wav', 'audio/wav'],
  ['mp3', 'audio/mpeg'],
  ['flac', 'audio/flac'],
  ['ogg', 'audio/ogg']
])

export const AUDIO_EXTENSIONS: string[] = [...MIME_TYPE_BY_EXTENSION.keys()]

/** The MIME type for a file, from its extension. Null: not a format the app plays. */
export function audioMimeType(filePath: string): string | null {
  const extension = filePath.split('.').pop()?.toLowerCase() ?? ''
  return MIME_TYPE_BY_EXTENSION.get(extension) ?? null
}
