// Preset and playlist names become file names (userData/presets/<name>.json). Two levels of
// checking, because the two questions are different:
// - isSafeFileStem: can this name ever leave its directory? Applied to every operation.
// - entryNameError: is this a name we are willing to create? Stricter, so a file saved on
//   Linux can still be copied to Windows or macOS, and worded for the Save dialog.

export const MAX_ENTRY_NAME_LENGTH = 80

// Characters Windows refuses in a file name, plus ASCII control characters.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARACTERS = /[\\/:*?"<>|\u0000-\u001f]/
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** True when `<name>.json` is guaranteed to stay inside the directory it is joined to. */
export function isSafeFileStem(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\u0000')
  )
}

/** Why `name` cannot be used for a new preset or playlist, or null when it can. */
export function entryNameError(name: string): string | null {
  if (name.trim() === '') return 'Enter a name.'
  if (name !== name.trim()) return 'A name cannot start or end with a space.'
  if (name.length > MAX_ENTRY_NAME_LENGTH) {
    return `Use at most ${MAX_ENTRY_NAME_LENGTH} characters.`
  }
  if (FORBIDDEN_CHARACTERS.test(name)) return 'A name cannot contain / \\ : * ? " < > |'
  if (name.startsWith('.') || name.endsWith('.')) return 'A name cannot start or end with a dot.'
  if (WINDOWS_RESERVED.test(name)) return `"${name}" is a reserved name on Windows.`
  return null
}
