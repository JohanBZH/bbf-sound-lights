// What the admin's and the MC's pages share: talking to the service, building elements, and
// keeping up with changes. A module: each page imports what it uses, nothing is global.

const TIMEOUT_MS = 8000
const POLL_MS = 3000 // how often to ask while the event stream is not working
const SAFETY_MS = 15000 // and while it is, as a net under it

// call sends one request. It answers { status, ok, data }, or null when the service could
// not be reached or failed: null means "say the connection is lost", anything else is an
// answer to act on, refusals included.
export async function call(method, path, body) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal
    })
    let data = null
    try {
      data = await response.json()
    } catch {
      // No body (204), or an error page from something on the way: the status is enough.
    }
    return response.status >= 500 ? null : { status: response.status, ok: response.ok, data }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// el builds an element. Children that are strings become text nodes, never markup: a
// question written by anyone is shown as it was typed and cannot inject anything.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'class') node.className = value
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value)
    else if (value === true) node.setAttribute(name, '')
    else if (value !== false && value != null) node.setAttribute(name, value)
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child)
  }
  return node
}

export const $ = (id) => document.getElementById(id)

export function show(node, visible) {
  node.hidden = !visible
}

// oneAtATime wraps an async function so that it never runs twice at once. Called while it
// runs, it runs once more when done: the answer on its way may predate the change that
// caused the second call.
export function oneAtATime(fn) {
  let running = false
  let again = false
  return async function run() {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      await fn()
    } finally {
      running = false
      if (again) {
        again = false
        run()
      }
    }
  }
}

// follow keeps a page up to date: it calls refresh when the event stream says something
// changed, and on a timer in any case. The stream only ever says "ask now", so losing it
// costs a few seconds and nothing else. It returns the function that stops everything.
export function follow(path, refresh) {
  let stream = null
  let live = false
  let opened = 0
  let asked = 0

  const ask = () => {
    asked = Date.now()
    refresh()
  }
  const hangUp = () => {
    if (stream) stream.close()
    stream = null
    live = false
  }
  const listen = () => {
    if (stream || !window.EventSource) return
    // "again" lets the service count reconnections made by this code; those the browser
    // makes by itself are recognised by a header it adds.
    stream = new EventSource(opened++ ? path + '?again' : path)
    stream.addEventListener('state', () => {
      live = true
      ask()
    })
    stream.onerror = () => {
      live = false
      // CLOSED means the browser gave up (a refusal, a restart): drop the stream, the
      // clock below opens a new one.
      if (stream && stream.readyState === EventSource.CLOSED) hangUp()
      // A stream that breaks is news in itself: the service is restarting, or this
      // session has just been ended. Ask now rather than at the next turn of the clock,
      // but not more than once a second while the service stays unreachable.
      if (Date.now() - asked >= 1000) ask()
    }
  }

  listen()
  ask()
  const clock = setInterval(() => {
    if (document.hidden) return
    listen()
    if (Date.now() - asked >= (live ? SAFETY_MS : POLL_MS)) ask()
  }, 1000)
  const awake = () => {
    if (!document.hidden) ask()
  }
  document.addEventListener('visibilitychange', awake)
  window.addEventListener('online', awake)

  return () => {
    clearInterval(clock)
    document.removeEventListener('visibilitychange', awake)
    window.removeEventListener('online', awake)
    hangUp()
  }
}

// tabs makes the buttons of a nav show one section at a time: the button with
// data-tab="x" shows the element whose id is "tab-x". onShow is told which.
export function tabs(nav, onShow) {
  const buttons = [...nav.querySelectorAll('button[data-tab]')]
  const select = (name) => {
    for (const button of buttons) {
      const on = button.dataset.tab === name
      button.setAttribute('aria-pressed', String(on))
      show($('tab-' + button.dataset.tab), on)
    }
    if (onShow) onShow(name)
  }
  for (const button of buttons) button.addEventListener('click', () => select(button.dataset.tab))
  return select
}

// formError shows or clears the message under a form.
export function formError(form, message) {
  const line = form.querySelector('.error')
  line.textContent = message || ''
  line.hidden = !message
}
