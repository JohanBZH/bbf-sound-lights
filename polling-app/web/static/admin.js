// The admin's page. Same principle as the spectator's: it holds the last state the service
// gave it and draws that. Every button sends one request; the page then asks for the state
// again instead of guessing what the request changed.

import { $, call, el, follow, formError, oneAtATime, show, tabs } from './staff.js'

let state = null // the last answer of GET /api/admin/state
let stop = null // stops following changes, once signed in
let editing = null // { id, proposal } while the question form edits something
let statusTimer = null

// ---------- Talking to the service ----------

// say shows a refusal in the banner at the top; an empty message clears it.
function say(message) {
  $('notice').textContent = message || ''
  show($('notice'), Boolean(message))
}

// send performs an action and reports its outcome: true when the service did it.
async function send(method, path, body) {
  const answer = await call(method, path, body)
  show($('problem'), answer === null)
  if (answer === null) return false
  if (answer.status === 401) {
    signedOut()
    return false
  }
  say(answer.ok ? '' : (answer.data && answer.data.message) || 'Refused (' + answer.status + ')')
  refresh()
  return answer.ok
}

const refresh = oneAtATime(async () => {
  const answer = await call('GET', '/api/admin/state')
  show($('problem'), answer === null)
  if (answer === null) return
  if (answer.status === 401 || answer.status === 403) return signedOut()
  if (!answer.ok) return
  state = answer.data
  draw()
})

// ---------- Signing in and out ----------

function signedOut() {
  if (stop) stop()
  stop = null
  state = null
  clearInterval(statusTimer)
  show($('app'), false)
  show($('sign-in'), true)
}

function signedIn(me) {
  if (me.role !== 'admin') {
    formError($('sign-in-form'), 'This account is not an admin. The MC page is at /mc.')
    show($('sign-in'), true)
    return
  }
  $('who').textContent = me.name
  show($('sign-in'), false)
  show($('app'), true)
  if (!stop) stop = follow('/api/admin/events', refresh)
}

$('sign-in-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const answer = await call('POST', '/api/session', {
    name: form.name.value,
    password: form.password.value,
    remember: false
  })
  form.password.value = ''
  if (answer === null) return formError(form, 'The service cannot be reached.')
  if (answer.status === 429) return formError(form, 'Too many attempts. Wait a moment.')
  if (!answer.ok) return formError(form, 'Wrong name or password.')
  formError(form, '')
  signedIn(answer.data)
})

$('sign-out').addEventListener('click', async () => {
  await call('DELETE', '/api/session')
  signedOut()
})

// ---------- Drawing ----------

function outcomeLine(result) {
  if (result.status === 'cancelled') return 'Cancelled'
  if (!result.outcome || result.outcome.kind === 'none') return 'No vote'
  const names = result.outcome.leaders.map((i) => result.options[i])
  return result.outcome.kind === 'tie' ? 'Tie: ' + names.join(' / ') : 'Choice: ' + names[0]
}

// bars draws one line per option: its name, a bar, its count.
function bars(options, counts) {
  const most = Math.max(1, ...counts)
  return el(
    'ul',
    { class: 'bars' },
    options.map((option, i) =>
      el(
        'li',
        {},
        el('span', { class: 'bars__name' }, option),
        el('progress', { max: most, value: counts[i] || 0 }),
        el('span', { class: 'bars__count' }, String(counts[i] || 0))
      )
    )
  )
}

function button(label, onclick, cls) {
  return el('button', { type: 'button', class: cls || '', onclick }, label)
}

function draw() {
  const { room, question, lastResult, waiting, proposals, mc } = state

  $('count-waiting').textContent = waiting.length || ''
  $('count-proposals').textContent = proposals.length || ''
  // The list of programmes says whether a room can be opened, and another screen may have
  // changed it: while it is the tab shown, it follows.
  if (!$('tab-programmes').hidden) drawProgrammes()

  // Live
  show($('no-room'), !room)
  show($('room'), Boolean(room))
  if (room) {
    $('room-name').textContent = room.name
    $('room-code').textContent = room.code.slice(0, 3) + ' ' + room.code.slice(3)
    $('room-link').textContent = room.link
    $('room-link').href = room.link
    // The picture depends only on the room: ask for it once per room, not at every redraw.
    const qr = '/api/admin/room/qr.png?room=' + room.id
    if ($('room-qr').getAttribute('src') !== qr) $('room-qr').src = qr
    $('room-joined').textContent = room.participants + ' / ' + room.limit

    $('live-question').replaceChildren(
      ...(question
        ? [
            el('p', { class: 'question' }, question.text),
            bars(question.options, question.counts),
            el(
              'p',
              { class: 'hint' },
              question.votes + (question.votes === 1 ? ' vote' : ' votes')
            ),
            el(
              'div',
              { class: 'row' },
              button(
                'Close the vote',
                () => send('POST', `/api/admin/questions/${question.id}/close`),
                'primary'
              ),
              button('Cancel it', () => {
                if (confirm('Withdraw this question? No result will be announced.')) {
                  send('POST', `/api/admin/questions/${question.id}/cancel`)
                }
              })
            )
          ]
        : [el('p', { class: 'hint' }, 'No question is on the phones.')])
    )

    const next = waiting[0]
    $('next-question').replaceChildren(
      ...(next
        ? [
            el('p', { class: 'question' }, next.text),
            el('p', { class: 'hint' }, next.options.join(' / ')),
            el(
              'button',
              {
                type: 'button',
                class: 'primary',
                disabled: Boolean(question),
                onclick: () => send('POST', `/api/admin/questions/${next.id}/push`)
              },
              'Push to the phones'
            )
          ]
        : [el('p', { class: 'hint' }, 'The waiting list is empty.')])
    )

    $('last-result').replaceChildren(
      ...(lastResult
        ? [
            el('p', { class: 'question' }, lastResult.text),
            bars(lastResult.options, lastResult.counts),
            el('p', { class: 'outcome' }, outcomeLine(lastResult)),
            button('Ask again', () => send('POST', `/api/admin/questions/${lastResult.id}/again`))
          ]
        : [el('p', { class: 'hint' }, 'Nothing closed yet in this room.')])
    )
  }

  // Waiting list
  $('waiting').replaceChildren(
    ...(waiting.length
      ? waiting.map((q, i) =>
          el(
            'li',
            {},
            el(
              'div',
              { class: 'list__body' },
              el(
                'p',
                { class: 'question' },
                q.text,
                q.fromMc ? el('span', { class: 'tag' }, 'MC') : null
              ),
              el('p', { class: 'hint' }, q.options.join(' / '))
            ),
            el(
              'div',
              { class: 'row' },
              el(
                'button',
                { type: 'button', title: 'Move up', disabled: i === 0, onclick: () => move(i, -1) },
                '↑'
              ),
              el(
                'button',
                {
                  type: 'button',
                  title: 'Move down',
                  disabled: i === waiting.length - 1,
                  onclick: () => move(i, 1)
                },
                '↓'
              ),
              button('Edit', () => edit(q, false)),
              button('Delete', () => {
                if (confirm('Delete this question?')) send('DELETE', `/api/admin/questions/${q.id}`)
              }),
              el(
                'button',
                {
                  type: 'button',
                  class: 'primary',
                  disabled: !room || Boolean(question),
                  onclick: () => send('POST', `/api/admin/questions/${q.id}/push`)
                },
                'Push'
              )
            )
          )
        )
      : [el('li', { class: 'hint' }, 'Nothing is waiting.')])
  )

  // Proposals
  $('proposals').replaceChildren(
    ...(proposals.length
      ? proposals.map((q) =>
          el(
            'li',
            {},
            el(
              'div',
              { class: 'list__body' },
              el('p', { class: 'question' }, q.text),
              el('p', { class: 'hint' }, q.options.join(' / '))
            ),
            el(
              'div',
              { class: 'row' },
              button(
                'Accept',
                () => send('POST', `/api/admin/proposals/${q.id}/accept`),
                'primary'
              ),
              button('Edit, then accept', () => edit(q, true)),
              button('Reject', () => send('POST', `/api/admin/proposals/${q.id}/reject`))
            )
          )
        )
      : [el('li', { class: 'hint' }, 'No proposal is waiting for an answer.')])
  )

  // Settings
  const limit = $('limit-form').limit
  if (document.activeElement !== limit) limit.value = room ? room.limit : ''
  limit.disabled = !room
  $('mc-current').textContent = mc ? 'Current account: ' + mc.name : 'No MC account yet.'
}

// ---------- The question form: add, edit, or edit a proposal before accepting it ----------

function edit(q, proposal) {
  editing = { id: q.id, proposal }
  const form = $('question-form')
  form.text.value = q.text
  form.options.value = q.options.join('\n')
  $('question-form-title').textContent = proposal
    ? 'Edit the proposal, then accept it'
    : 'Edit the question'
  $('question-save').textContent = proposal ? 'Accept into the waiting list' : 'Save'
  show($('question-cancel'), true)
  formError(form, '')
  select('waiting')
  form.text.focus()
}

function stopEditing() {
  editing = null
  const form = $('question-form')
  form.reset()
  $('question-form-title').textContent = 'New question'
  $('question-save').textContent = 'Add to the waiting list'
  show($('question-cancel'), false)
  formError(form, '')
}

$('question-cancel').addEventListener('click', stopEditing)

$('question-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const body = {
    text: form.text.value,
    options: form.options.value.split('\n').filter((line) => line.trim() !== '')
  }
  let answer
  if (!editing) answer = await call('POST', '/api/admin/questions', body)
  else if (editing.proposal)
    answer = await call('POST', `/api/admin/proposals/${editing.id}/accept`, body)
  else answer = await call('PUT', `/api/admin/questions/${editing.id}`, body)

  if (answer === null) return formError(form, 'The service cannot be reached.')
  if (answer.status === 401) return signedOut()
  if (!answer.ok) return formError(form, (answer.data && answer.data.message) || 'Refused.')
  stopEditing()
  refresh()
})

// move swaps a question with its neighbour and sends the whole new order. The service
// refuses an order made from a list that changed in the meantime, and the page then redraws
// the real one.
function move(index, by) {
  const ids = state.waiting.map((q) => q.id)
  const [id] = ids.splice(index, 1)
  ids.splice(index + by, 0, id)
  send('PUT', '/api/admin/waiting', { ids })
}

// ---------- Room ----------

$('open-room-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.target
  send('POST', '/api/admin/room', { name: form.name.value, limit: Number(form.limit.value) })
})

$('close-room').addEventListener('click', () => {
  if (
    confirm(
      'Close the room? Every phone goes back to the code screen, and who voted what is deleted. Questions and results are kept.'
    )
  ) {
    send('DELETE', '/api/admin/room')
  }
})

$('limit-form').addEventListener('submit', (event) => {
  event.preventDefault()
  send('PATCH', '/api/admin/room', { limit: Number(event.target.limit.value) })
})

// ---------- Settings: the MC's account and the devices ----------

$('mc-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const answer = await call('PUT', '/api/admin/mc', {
    name: form.name.value,
    password: form.password.value
  })
  if (answer === null) return formError(form, 'The service cannot be reached.')
  if (answer.status === 401) return signedOut()
  if (!answer.ok) return formError(form, (answer.data && answer.data.message) || 'Refused.')
  form.reset()
  formError(form, '')
  refresh()
  drawDevices()
})

const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

async function drawDevices() {
  const answer = await call('GET', '/api/admin/devices')
  if (!answer || !answer.ok) return
  $('devices').replaceChildren(
    ...answer.data.devices.map((d) =>
      el(
        'tr',
        {},
        el('td', {}, d.account + ' (' + d.role + ')'),
        el('td', {}, d.label + (d.current ? ', this one' : '')),
        el('td', {}, when(d.lastSeenAt)),
        el('td', {}, when(d.expiresAt) + (d.remembered ? ', remembered' : '')),
        el(
          'td',
          {},
          d.current
            ? null
            : button('Forget', async () => {
                await send('DELETE', `/api/admin/devices/${d.id}`)
                drawDevices()
              })
        )
      )
    )
  )
}

// ---------- History ----------

async function drawHistory() {
  const answer = await call('GET', '/api/admin/history')
  if (!answer || !answer.ok) return
  const shows = answer.data.shows.filter((s) => s.questions.length > 0)
  $('history').replaceChildren(
    ...(shows.length
      ? shows.map((s) =>
          el(
            'div',
            { class: 'card' },
            el('h2', {}, s.name + ', ' + when(s.openedAt)),
            el(
              'ul',
              { class: 'list' },
              s.questions.map((q) =>
                el(
                  'li',
                  {},
                  el(
                    'div',
                    { class: 'list__body' },
                    el('p', { class: 'question' }, q.text),
                    el(
                      'p',
                      { class: 'hint' },
                      q.options.map((o, i) => o + ' ' + (q.counts[i] || 0)).join(' / ')
                    ),
                    el('p', { class: 'outcome' }, outcomeLine(q))
                  ),
                  button('Ask again', () => send('POST', `/api/admin/questions/${q.id}/again`))
                )
              )
            )
          )
        )
      : [
          el(
            'div',
            { class: 'card' },
            el('p', { class: 'hint' }, 'No question has been asked yet.')
          )
        ])
  )
}

// ---------- Status ----------

const megabytes = (bytes) => (bytes / 1048576).toFixed(1) + ' MB'

function duration(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${seconds} s`
}

async function drawStatus() {
  const answer = await call('GET', '/api/admin/metrics')
  if (!answer || !answer.ok) return
  const m = answer.data
  const figures = [
    ['Phones in the room', m.room ? `${m.room.participants} / ${m.room.limit}` : 'no room open'],
    [
      'Open streams',
      `${m.streams.spectators} phones, ${m.streams.mc} MC, ${m.streams.admin} admin`
    ],
    ['Stream reconnections', m.streamReconnections],
    ['Votes, last minute', m.votes1m],
    [
      'Time to record a vote',
      m.voteMs.samples
        ? `median ${m.voteMs.median.toFixed(1)} ms, 95 % under ${m.voteMs.p95.toFixed(1)} ms`
        : 'no vote yet'
    ],
    ['Requests, last 5 minutes', m.requests5m],
    ['Errors, last 5 minutes', m.errors5m],
    ['Database', megabytes(m.databaseBytes)],
    ['Memory', megabytes(m.memoryBytes)],
    ['Goroutines', m.goroutines],
    ['Up for', duration(m.uptimeSeconds)],
    ['Version', `${m.version} (${m.goVersion})`]
  ]
  $('status').replaceChildren(
    ...figures.flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, String(value))])
  )
}

// ---------- Programmes ----------

// A programme is written as text: one block per question, the question on its first line and
// one option per following line, blocks separated by an empty line. A whole evening fits one
// field, and can be pasted from anywhere.
function questionsToText(questions) {
  return questions.map((q) => [q.text, ...q.options].join('\n')).join('\n\n')
}

function textToQuestions(text) {
  return text
    .split(/\n[ \t]*\n/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
    )
    .filter((lines) => lines.length > 0)
    .map(([first, ...options]) => ({ text: first, options }))
}

let programmeEdited = null // the id of the programme in the form, null for a new one

function stopEditingProgramme() {
  programmeEdited = null
  const form = $('programme-form')
  form.reset()
  $('programme-form-title').textContent = 'New programme'
  show($('programme-cancel'), false)
  formError(form, '')
}

async function editProgramme(id) {
  const answer = await call('GET', `/api/admin/programmes/${id}`)
  if (!answer || !answer.ok) return drawProgrammes()
  const form = $('programme-form')
  programmeEdited = id
  form.name.value = answer.data.name
  form.limit.value = answer.data.limit
  form.questions.value = questionsToText(answer.data.questions)
  $('programme-form-title').textContent = 'Edit the programme'
  show($('programme-cancel'), true)
  formError(form, '')
  form.name.focus()
}

async function drawProgrammes() {
  const answer = await call('GET', '/api/admin/programmes')
  if (!answer) return
  if (answer.status === 401) return signedOut()
  if (!answer.ok) return
  const list = answer.data.programmes
  const roomOpen = Boolean(state && state.room)
  $('programmes').replaceChildren(
    ...(list.length
      ? list.map((p) =>
          el(
            'li',
            {},
            el(
              'div',
              { class: 'list__body' },
              el('p', { class: 'question' }, p.name),
              el(
                'p',
                { class: 'hint' },
                `${p.questions} ${p.questions === 1 ? 'question' : 'questions'} · limit ${p.limit}`
              )
            ),
            el(
              'div',
              { class: 'row' },
              button('Edit', () => editProgramme(p.id)),
              button('Delete', async () => {
                if (!confirm(`Delete the programme « ${p.name} »?`)) return
                await send('DELETE', `/api/admin/programmes/${p.id}`)
                if (programmeEdited === p.id) stopEditingProgramme()
                drawProgrammes()
              }),
              el(
                'button',
                {
                  type: 'button',
                  class: 'primary',
                  disabled: roomOpen,
                  title: roomOpen ? 'A room is already open' : '',
                  onclick: async () => {
                    if (await send('POST', '/api/admin/room', { programme: p.id })) select('live')
                  }
                },
                'Open the room with it'
              )
            )
          )
        )
      : [el('li', { class: 'hint' }, 'No programme yet.')])
  )
}

$('programme-cancel').addEventListener('click', stopEditingProgramme)

$('programme-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const body = {
    name: form.name.value,
    limit: Number(form.limit.value),
    questions: textToQuestions(form.questions.value)
  }
  const answer =
    programmeEdited === null
      ? await call('POST', '/api/admin/programmes', body)
      : await call('PUT', `/api/admin/programmes/${programmeEdited}`, body)
  if (answer === null) return formError(form, 'The service cannot be reached.')
  if (answer.status === 401) return signedOut()
  if (!answer.ok) return formError(form, (answer.data && answer.data.message) || 'Refused.')
  stopEditingProgramme()
  drawProgrammes()
})

// ---------- Tabs and start ----------

const select = tabs($('tabs'), (name) => {
  clearInterval(statusTimer)
  if (name === 'history') drawHistory()
  if (name === 'programmes') drawProgrammes()
  if (name === 'settings') drawDevices()
  if (name === 'status') {
    drawStatus()
    statusTimer = setInterval(() => {
      if (!document.hidden) drawStatus()
    }, 2000)
  }
})

// A session may already exist: ask who is there before showing anything.
const me = await call('GET', '/api/me')
if (me && me.ok) signedIn(me.data)
else show($('sign-in'), true)
