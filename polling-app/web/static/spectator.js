// The spectator page. Plain JavaScript, no build step: what is in this file is what runs.
//
// The page never keeps a history of what happened. It holds the last state the server gave it
// and draws that. A phone that slept, a page that was reloaded and a phone that just arrived
// all do the same thing: ask for the state, draw it.
//
// It learns that the state changed in two ways. The fast one is the event stream: one
// connection kept open, on which the server writes a line when something changes. The sure one
// is asking again on a timer. The stream only ever says "ask now"; it carries no content. So
// when it is unavailable, nothing is lost but a couple of seconds.
//
// One rule above the others: the page never shows a choice as recorded before the server has
// said so. A vote being sent, a vote recorded and a vote that failed look different.
;(() => {
  'use strict'

  const POLL_MS = 3000 // how often the state is asked for while the stream is not working
  const SAFETY_MS = 10000 // and while it is: a net under the stream, in case it stalls silently
  const TIMEOUT_MS = 8000 // a request with no answer after this long counts as lost
  const CLOSED_MS = 4000 // how long "Le vote est clos" stays before "La question arrive"

  const SCREENS = ['loading', 'join', 'full', 'waiting', 'question', 'closed']
  const el = (id) => document.getElementById(id)

  let state = null // the last state received; null while this browser is in no room
  let screen = 'loading'
  let drawnQuestion = null // id of the question whose buttons are on the page
  let sending = null // index of the option being sent, or null
  let failed = null // index of the option whose sending failed, or null
  let closedTimer = null
  let lastCode = ''
  let asking = false // a request for the state is on its way
  let asked = 0 // when the state was last asked for
  let askAgain = false // told of a change while a request was already on its way
  let stream = null // the EventSource, while this browser is in a room
  let live = false // the stream has delivered something since it was opened
  let opened = 0 // how many times a stream was opened by this page
  let votes = 0 // how many votes were acknowledged; see refresh

  // ---------- Talking to the server ----------

  // call sends one request. It answers { status, ok, data }, or throws when no answer came:
  // no network, or nothing within TIMEOUT_MS.
  async function call(method, path, body) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        // An answer that is not JSON comes from something between the phone and the service
        // (an error page of the tunnel, a captive portal). The status code is enough.
      }
      return { status: response.status, ok: response.ok, data }
    } finally {
      clearTimeout(timer)
    }
  }

  // An answer in the 500s means the service, or the path to it, is in trouble: same case as
  // no answer at all.
  async function reach(method, path, body) {
    try {
      const answer = await call(method, path, body)
      return answer.status >= 500 ? null : answer
    } catch {
      return null
    }
  }

  async function refresh() {
    // One question to the server at a time: answers then arrive in the order they were asked.
    if (asking) {
      // The answer on its way may have left the server before the change that brings us
      // here. Remember to ask once more when it lands.
      askAgain = true
      return
    }
    asking = true
    asked = Date.now()
    const votesBefore = votes
    const answer = await reach('GET', '/api/state')
    asking = false

    setProblem(answer === null)
    if (answer !== null && votes === votesBefore) {
      if (answer.status === 401) leaveRoom()
      else if (answer.ok) apply(answer.data)
    }
    // (When a vote was acknowledged while the answer was on its way, the answer may predate
    // the vote and would show the choice as not recorded: it is dropped.)

    if (askAgain) {
      askAgain = false
      if (answer !== null) refresh()
    }
  }

  // ---------- Drawing ----------

  function show(name) {
    if (name === screen) return
    screen = name
    for (const s of SCREENS) el('screen-' + s).hidden = s !== name
    if (name === 'join') el('code').focus()
  }

  function setProblem(on) {
    el('problem').hidden = !on
  }

  // apply takes a new state from the server and decides what changed.
  function apply(next) {
    const previous = state && state.question
    state = next
    listen()

    const gone = previous && (!next.question || next.question.id !== previous.id)
    if (gone) {
      sending = null
      failed = null
      if (!next.question) {
        // The question this phone was showing has been closed.
        show('closed')
        clearTimeout(closedTimer)
        closedTimer = setTimeout(() => {
          closedTimer = null
          render()
        }, CLOSED_MS)
        return
      }
    }
    render()
  }

  function render() {
    if (!state) return
    if (!state.question) {
      if (closedTimer === null) show('waiting')
      return
    }
    // A new question cuts "Le vote est clos" short.
    clearTimeout(closedTimer)
    closedTimer = null
    drawQuestion(state.question)
    show('question')
  }

  function drawQuestion(question) {
    const box = el('options')

    // The buttons are built once per question, not at every refresh: rebuilding them would
    // drop the focus and make a tap land on nothing.
    if (drawnQuestion !== question.id) {
      drawnQuestion = question.id
      // textContent, never innerHTML: the text of a question is shown as text, whatever it
      // contains.
      el('question-text').textContent = question.text
      box.replaceChildren(
        ...question.options.map((text, index) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'option'
          button.textContent = text
          button.addEventListener('click', () => vote(index))
          return button
        })
      )
    }

    Array.from(box.children).forEach((button, index) => {
      button.setAttribute('aria-pressed', String(state.choice === index))
      button.classList.toggle('option--sending', sending === index)
      button.disabled = sending !== null
    })

    let status = ''
    if (sending !== null) status = 'Envoi…'
    else if (failed !== null) status = 'Votre choix n’a pas pu être envoyé.'
    else if (state.choice !== null)
      status = 'Votre choix est enregistré. Vous pouvez encore le changer.'
    el('vote-status').textContent = status
    el('vote-status').classList.toggle('note--alert', failed !== null && sending === null)
    el('vote-retry').hidden = failed === null || sending !== null
  }

  // ---------- Voting ----------

  async function vote(index) {
    if (sending !== null || !state || !state.question) return
    if (state.choice === index && failed === null) return // already recorded, nothing to send

    const question = state.question
    sending = index
    failed = null
    render()

    const answer = await reach('POST', '/api/vote', { questionId: question.id, choice: index })

    // The state may have moved on while the request was on its way.
    if (!state || !state.question || state.question.id !== question.id) return
    sending = null

    if (answer && answer.ok) {
      state.choice = answer.data.choice // only now does the page show the choice as recorded
      votes++
    } else if (answer && answer.status === 409) {
      // Closed while the vote was on its way: say so, the next refresh will confirm.
      apply({ ...state, phase: 'waiting', question: null, choice: null })
      return
    } else if (answer && answer.status === 401) {
      leaveRoom()
      return
    } else {
      failed = index
    }
    render()
  }

  // ---------- The event stream ----------

  // listen opens the stream if it is not open. The browser sends the cookie with it, as with
  // any request to this site.
  function listen() {
    if (stream || !window.EventSource) return
    // "again" lets the service count the reconnections made here; those the browser makes
    // by itself are recognised by a header it adds.
    stream = new EventSource(opened++ ? '/api/events?again' : '/api/events')
    stream.addEventListener('state', () => {
      live = true
      refresh()
    })
    stream.onerror = () => {
      live = false
      // After a network error the browser reconnects by itself, and readyState is
      // CONNECTING. After a refusal from the server (the room closed, the service is
      // restarting) it gives up, and readyState is CLOSED: drop the stream, the clock
      // below asks for the state and opens a new one if this browser is still in a room.
      if (stream && stream.readyState === EventSource.CLOSED) hangUp()
    }
  }

  function hangUp() {
    if (stream) stream.close()
    stream = null
    live = false
  }

  // ---------- Joining and leaving ----------

  function leaveRoom() {
    hangUp()
    state = null
    drawnQuestion = null
    sending = null
    failed = null
    clearTimeout(closedTimer)
    closedTimer = null
    // Someone typing a code, or reading "La salle est complète", is left alone.
    if (screen !== 'join' && screen !== 'full') show('join')
  }

  async function join(code) {
    lastCode = code
    el('join-error').textContent = ''
    el('join-button').disabled = true
    el('full-retry').disabled = true
    const answer = await reach('POST', '/api/join', { code })
    el('join-button').disabled = false
    el('full-retry').disabled = false

    setProblem(false)
    if (answer && answer.ok) {
      apply(answer.data)
    } else if (answer && answer.status === 409) {
      show('full')
    } else {
      show('join')
      // 429: too many wrong codes came from this phone's address, which on mobile data
      // may be shared with other phones. Saying "wrong code" would be untrue.
      el('join-error').textContent =
        answer === null
          ? 'Connexion impossible. Réessayez.'
          : answer.status === 429
            ? 'Trop d’essais. Patientez une minute, puis réessayez.'
            : 'Ce code n’est pas le bon. Vérifiez les six chiffres.'
    }
  }

  // ---------- Starting ----------

  el('join-form').addEventListener('submit', (event) => {
    event.preventDefault()
    join(el('code').value)
  })
  el('full-retry').addEventListener('click', () => join(lastCode))
  el('vote-retry').addEventListener('click', () => {
    if (failed !== null) vote(failed)
  })

  // Ask at once when the phone wakes up or finds the network again, instead of waiting for
  // the next turn of the clock.
  const awake = () => {
    if (!document.hidden && (state || screen === 'loading')) refresh()
  }
  document.addEventListener('visibilitychange', awake)
  window.addEventListener('online', awake)

  // The clock. It looks every second whether it is time to ask: often while the stream is
  // not working, rarely while it is. It only asks while this browser is in a room, or has not
  // yet managed to find out whether it is. A page in the background asks nothing.
  setInterval(() => {
    if (document.hidden || !(state || screen === 'loading')) return
    if (state) listen() // reopens a stream that was dropped
    if (Date.now() - asked >= (live ? SAFETY_MS : POLL_MS)) refresh()
  }, 1000)

  // A QR code leads to /?code=123456: join at once, and take the code out of the address so
  // that a reload or a shared screenshot does not carry it.
  const code = new URLSearchParams(location.search).get('code')
  if (code) {
    history.replaceState(null, '', location.pathname)
    join(code)
  } else {
    refresh()
  }
})()
