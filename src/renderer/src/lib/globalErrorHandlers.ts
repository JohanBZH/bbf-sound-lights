import { reportError } from './reportError'

let installed = false

/**
 * Last line of defence for failures nobody handled: a promise rejected with no catch, or an
 * exception thrown from an event handler or a timer. Without this they only reach the
 * DevTools console, which is closed during a show, so the operator sees an action that did
 * nothing and has no idea why.
 *
 * Call sites should still handle their own failures with a message that says what was being
 * done (see reportError). This is for the ones that were missed.
 */
export function installGlobalErrorHandlers(): void {
  if (installed) return
  installed = true

  window.addEventListener('unhandledrejection', (event) => {
    reportError('Something went wrong', event.reason, 'unhandled')
  })
  window.addEventListener('error', (event) => {
    // Resource load failures (an <img> or <audio> element) also arrive here, with no error
    // object. Those are reported by whoever owns the element.
    if (event.error === null || event.error === undefined) return
    reportError('Something went wrong', event.error, 'unhandled')
  })
}
