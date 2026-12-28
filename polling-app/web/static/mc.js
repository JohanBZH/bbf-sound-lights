// The MC's page: the counts of the open question as they come in, the outcome once it is
// closed, and a form to propose questions to the admin.

import { $, call, el, follow, formError, oneAtATime, show, tabs } from './staff.js'

let stop = null

const refresh = oneAtATime(async () => {
  const answer = await call('GET', '/api/mc/state')
  show($('problem'), answer === null)
  if (answer === null) return
  if (answer.status === 401 || answer.status === 403) return signedOut()
  if (answer.ok) draw(answer.data)
})

// ---------- Signing in and out ----------

function signedOut() {
  if (stop) stop()
  stop = null
  show($('app'), false)
  show($('sign-in'), true)
}

// This page is the MC's only. The service refuses an admin on every route it calls; saying
// so here spares the admin a page that stays empty, and gives the session back at once.
async function signedIn(me) {
  if (me.role !== 'mc') {
    await call('DELETE', '/api/session')
    formError($('sign-in-form'), 'Ce compte est celui de l’admin. Sa page est à l’adresse /admin.')
    show($('sign-in'), true)
    return
  }
  show($('sign-in'), false)
  show($('app'), true)
  if (!stop) stop = follow('/api/mc/events', refresh)
  drawProposals()
}

$('sign-in-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const answer = await call('POST', '/api/session', {
    name: form.name.value,
    password: form.password.value,
    remember: form.remember.checked
  })
  form.password.value = ''
  if (answer === null) return formError(form, 'Le service est injoignable.')
  if (answer.status === 429) return formError(form, 'Trop de tentatives. Patientez un instant.')
  if (!answer.ok) return formError(form, 'Nom ou mot de passe incorrect.')
  formError(form, '')
  signedIn(answer.data)
})

$('sign-out').addEventListener('click', async () => {
  await call('DELETE', '/api/session')
  signedOut()
})

// ---------- The vote ----------

function outcomeLine(result) {
  if (!result.outcome || result.outcome.kind === 'none') return 'Aucun vote'
  const names = result.outcome.leaders.map((i) => result.options[i])
  return result.outcome.kind === 'tie' ? 'Ex æquo : ' + names.join(' / ') : 'Choix : ' + names[0]
}

function draw(state) {
  const { room, question, lastResult } = state
  $('room-line').textContent = room ? `${room.name} · ${room.participants} / ${room.limit}` : ''

  // What is shown: the open question if there is one, else the last result, else a line
  // that says what is being waited for.
  const shown = question || lastResult
  show($('question'), Boolean(room && shown))
  show($('idle'), !(room && shown))
  if (!room) {
    $('idle').textContent = 'Aucune salle n’est ouverte.'
    return
  }
  if (!shown) {
    $('idle').textContent = 'En attente de la première question.'
    return
  }

  $('question-state').textContent = question ? 'Vote en cours' : 'Vote clos'
  $('question-text').textContent = shown.text
  const most = Math.max(1, ...shown.counts)
  const leaders = !question && shown.outcome ? shown.outcome.leaders : []
  $('bars').replaceChildren(
    ...shown.options.map((option, i) =>
      el(
        'li',
        { class: leaders.includes(i) ? 'bars__lead' : '' },
        el('span', { class: 'bars__name' }, option),
        el('progress', { max: most, value: shown.counts[i] || 0 }),
        el('span', { class: 'bars__count' }, String(shown.counts[i] || 0))
      )
    )
  )
  show($('outcome'), !question)
  if (!question) $('outcome').textContent = outcomeLine(shown)
  $('votes').textContent = shown.votes + (shown.votes > 1 ? ' votes' : ' vote')
}

// ---------- Proposals ----------

const STATUS = { pending: 'en attente', accepted: 'acceptée', rejected: 'refusée' }

async function drawProposals() {
  const answer = await call('GET', '/api/mc/proposals')
  if (!answer || !answer.ok) return
  const list = answer.data.proposals
  $('proposals').replaceChildren(
    ...(list.length
      ? list.map((p) =>
          el(
            'li',
            {},
            el(
              'div',
              { class: 'list__body' },
              el('p', { class: 'question' }, p.text),
              el('p', { class: 'hint' }, p.options.join(' / '))
            ),
            el('span', { class: 'tag tag--' + p.status }, STATUS[p.status] || p.status)
          )
        )
      : [el('li', { class: 'hint' }, 'Aucune proposition pour l’instant.')])
  )
}

$('propose-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const options = [...form.querySelectorAll('input[name=option]')]
    .map((i) => i.value)
    .filter((v) => v.trim() !== '')
  const answer = await call('POST', '/api/mc/proposals', { text: form.text.value, options })
  if (answer === null)
    return formError(form, 'Le service est injoignable. La proposition n’est pas partie.')
  if (answer.status === 401) return signedOut()
  if (answer.status === 429)
    return formError(form, 'Trop de propositions à la suite. Patientez un instant.')
  if (!answer.ok)
    return formError(
      form,
      'Proposition refusée : vérifiez le texte et les choix (2 à 6, tous différents).'
    )
  form.reset()
  formError(form, '')
  drawProposals()
})

// The list of proposals changes when the admin decides: redraw it when its tab is shown and
// whenever the service says something changed.
tabs($('tabs'), (name) => {
  if (name === 'propose') drawProposals()
})

const me = await call('GET', '/api/me')
// An admin session found here was opened on the admin's page, in this browser: it is left
// alone, and this page asks for the MC's.
if (me && me.ok && me.data.role === 'mc') signedIn(me.data)
else show($('sign-in'), true)
