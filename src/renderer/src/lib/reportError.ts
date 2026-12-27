import { useAppStore } from '../store/appStore'

/**
 * The part of an error worth showing. A rejected IPC call arrives wrapped by Electron as
 * "Error invoking remote method 'playlist:read': Error: The playlist "x" is damaged..."; the
 * channel name means nothing to the operator, so only what the main process said is kept.
 */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const message = raw
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^(?:[A-Za-z]*Error):\s*/, '')
    .trim()
  return message === '' ? 'Unknown error' : message
}

/**
 * Reports a failure to the operator and to the console. `context` says what was being done,
 * in the operator's words ("Could not save the playlist"); the error says why.
 *
 * Use it wherever an async call is started without being awaited by something that handles
 * its failure: `void doThing().catch((error) => reportError('Could not do the thing', error))`.
 */
export function reportError(context: string, error: unknown, key?: string): void {
  console.error(`${context}:`, error)
  useAppStore.getState().pushNotice({
    kind: 'error',
    message: `${context}: ${errorMessage(error)}`,
    key: key ?? context
  })
}
