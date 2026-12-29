// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import WebVoteScreen from './WebVoteScreen'
import WebVoteStrip from './WebVoteStrip'
import { useAppStore } from '../../store/appStore'
import { resetAudienceScreen } from '../../soundcheck/audienceScreen'
import { initWebVote, resetWebVoteController } from '../../webVote/webVoteController'
import {
  SIGNED_OUT_SNAPSHOT,
  type AdminState,
  type WebVoteAnswer,
  type WebVoteSnapshot
} from '../../../../shared/types/webVote'

const SERVER = 'https://vote.example'

const ROOM = {
  id: 4,
  name: 'La nuit du dragon',
  code: '482715',
  link: `${SERVER}/?code=482715`,
  limit: 150,
  participants: 86
}

const state = (over: Partial<AdminState> = {}): AdminState => ({
  version: 1,
  room: ROOM,
  question: null,
  lastResult: null,
  waiting: [
    { id: 11, text: 'Le dragon est-il épargné ?', options: ['Oui', 'Non'], fromMc: false },
    { id: 12, text: 'Qui porte la couronne ?', options: ['A', 'B', 'C'], fromMc: true }
  ],
  proposals: [],
  mc: null,
  ...over
})

const online = (over: Partial<AdminState> = {}): WebVoteSnapshot => ({
  settings: { server: SERVER, name: 'regie', height: 340 },
  link: 'online',
  account: 'regie',
  state: state(over),
  seenAt: Date.now(),
  notice: null
})

const LIVE = {
  id: 12,
  text: 'Qui porte la couronne ?',
  options: ['A', 'B', 'C'],
  counts: [40, 20, 3],
  votes: 63
}
const CLOSED = {
  id: 12,
  text: 'Qui porte la couronne ?',
  options: ['La reine Aliénor', 'Le chevalier noir'],
  status: 'closed' as const,
  counts: [40, 23],
  votes: 63,
  outcome: { kind: 'winner' as const, leaders: [0] },
  closedAt: '2026-12-29T20:00:00Z'
}

let api: Record<string, ReturnType<typeof vi.fn>>
let push: (snapshot: WebVoteSnapshot) => void
// What the service answers to a request, by "METHOD path".
let answers: Record<string, WebVoteAnswer | null>

const requested = (): string[] =>
  api.webVoteRequest.mock.calls.map(([method, path]) => `${method} ${path}`)
const bodyOf = (route: string): unknown =>
  api.webVoteRequest.mock.calls.find(([method, path]) => `${method} ${path}` === route)?.[2]
const notices = (): string[] => useAppStore.getState().notices.map((notice) => notice.message)

async function show(snapshot: WebVoteSnapshot): Promise<void> {
  api.getWebVoteSnapshot.mockResolvedValue(snapshot)
  await act(async () => {
    await initWebVote()
  })
}

beforeEach(() => {
  answers = {}
  api = {
    getWebVoteSnapshot: vi.fn(() => Promise.resolve(SIGNED_OUT_SNAPSHOT)),
    onWebVoteSnapshot: vi.fn((listener: (snapshot: WebVoteSnapshot) => void) => {
      push = (snapshot) => act(() => listener(snapshot))
      return () => {}
    }),
    getWebVoteKeychain: vi.fn(() =>
      Promise.resolve({ canRemember: true, backend: 'gnome_libsecret' })
    ),
    webVoteSignIn: vi.fn(() => Promise.resolve({ ok: true })),
    webVoteSignOut: vi.fn(() => Promise.resolve()),
    webVoteRequest: vi.fn((method: string, path: string) =>
      Promise.resolve(
        `${method} ${path}` in answers
          ? answers[`${method} ${path}`]
          : { status: 200, ok: true, data: {} }
      )
    ),
    getWebVoteRoomQr: vi.fn(() => Promise.resolve('data:image/png;base64,iVBORw0KGgo=')),
    refreshWebVote: vi.fn(() => Promise.resolve()),
    updateVoteDisplay: vi.fn(() => Promise.resolve()),
    openVoteDisplay: vi.fn(() => Promise.resolve())
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  resetWebVoteController()
  resetAudienceScreen()
  act(() => {
    useAppStore.setState({ webVote: { snapshot: SIGNED_OUT_SNAPSHOT }, notices: [] })
  })
})

afterEach(cleanup)

describe('signing in', () => {
  it('shows the form, filled with the address and the name used last', async () => {
    await show({ ...SIGNED_OUT_SNAPSHOT, settings: { server: SERVER, name: 'regie', height: 340 } })
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-status')).toHaveTextContent('Not signed in')
    expect(screen.getByTestId('web-vote-server')).toHaveValue(SERVER)
    expect(screen.getByTestId('web-vote-name')).toHaveValue('regie')
    expect(screen.getByTestId('web-vote-password')).toHaveValue('')
    expect(screen.getByTestId('web-vote-password')).toHaveAttribute('type', 'password')
    // Signed out, there is nothing to switch between.
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })

  it('sends what was typed, and offers to stay signed in when the machine can keep a session', async () => {
    const user = userEvent.setup()
    await show(SIGNED_OUT_SNAPSHOT)
    render(<WebVoteScreen />)
    await waitFor(() => expect(screen.getByTestId('web-vote-remember')).toBeEnabled())
    expect(screen.getByTestId('web-vote-remember')).toBeChecked()
    expect(screen.getByTestId('web-vote-keychain')).toHaveTextContent('gnome_libsecret')
    // The first time, the form starts on the show's own service.
    expect(screen.getByTestId('web-vote-server')).toHaveValue('https://missgameever.fun')

    await user.clear(screen.getByTestId('web-vote-server'))
    await user.type(screen.getByTestId('web-vote-server'), 'vote.example')
    await user.type(screen.getByTestId('web-vote-name'), 'regie')
    await user.type(screen.getByTestId('web-vote-password'), 'un mot de passe long')
    await user.click(screen.getByTestId('web-vote-sign-in-submit'))

    expect(api.webVoteSignIn).toHaveBeenCalledWith({
      server: 'vote.example',
      name: 'regie',
      password: 'un mot de passe long',
      remember: true
    })
    // Once accepted, the password is not kept in the page.
    await waitFor(() => expect(screen.getByTestId('web-vote-password')).toHaveValue(''))
  })

  it('without a keychain, says the session will not be kept, and why', async () => {
    api.getWebVoteKeychain.mockResolvedValue({ canRemember: false, backend: 'basic_text' })
    await show(SIGNED_OUT_SNAPSHOT)
    render(<WebVoteScreen />)
    expect(await screen.findByTestId('web-vote-no-keychain')).toHaveTextContent(
      'no keychain was found to protect a session (basic_text)'
    )
    expect(screen.getByTestId('web-vote-remember')).toBeDisabled()
    expect(screen.getByTestId('web-vote-remember')).not.toBeChecked()
  })

  it('shows a refusal next to the form and keeps what was typed', async () => {
    const user = userEvent.setup()
    api.webVoteSignIn.mockResolvedValue({
      ok: false,
      reason: 'refused',
      message: 'Wrong name or password.'
    })
    await show({ ...SIGNED_OUT_SNAPSHOT, settings: { server: SERVER, name: 'regie', height: 340 } })
    render(<WebVoteScreen />)
    await user.type(screen.getByTestId('web-vote-password'), 'pas le bon')
    await user.click(screen.getByTestId('web-vote-sign-in-submit'))
    expect(await screen.findByTestId('web-vote-sign-in-problem')).toHaveTextContent(
      'Wrong name or password.'
    )
    expect(screen.getByTestId('web-vote-password')).toHaveValue('pas le bon')
  })

  it('does not send an incomplete form', async () => {
    const user = userEvent.setup()
    await show(SIGNED_OUT_SNAPSHOT)
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-sign-in-submit'))
    expect(screen.getByTestId('web-vote-sign-in-problem')).toBeInTheDocument()
    expect(api.webVoteSignIn).not.toHaveBeenCalled()
  })

  it('says why the form is back when the service ended the session', async () => {
    await show({ ...SIGNED_OUT_SNAPSHOT, notice: 'session-ended' })
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-session-ended')).toBeInTheDocument()
  })
})

describe('with no room open', () => {
  it('offers the saved programmes, and opens the room with the one picked', async () => {
    const user = userEvent.setup()
    answers['GET /api/admin/programmes'] = {
      status: 200,
      ok: true,
      data: {
        programmes: [
          { id: 3, name: 'La nuit du dragon', limit: 150, questions: 8, updatedAt: '' },
          { id: 5, name: 'Matinée', limit: 60, questions: 4, updatedAt: '' }
        ]
      }
    }
    await show(online({ room: null, waiting: [] }))
    render(<WebVoteScreen />)
    const pick = await screen.findByTestId('web-vote-programme-pick')
    await waitFor(() => expect(pick).toHaveValue('3'))
    await user.selectOptions(pick, '5')
    await user.click(screen.getByTestId('web-vote-open-programme'))
    expect(bodyOf('POST /api/admin/room')).toEqual({ programme: 5 })
  })

  it('without a programme, goes straight to an empty room, within the limits of the service', async () => {
    const user = userEvent.setup()
    answers['GET /api/admin/programmes'] = { status: 200, ok: true, data: { programmes: [] } }
    await show(online({ room: null, waiting: [] }))
    render(<WebVoteScreen />)
    await user.type(await screen.findByTestId('web-vote-room-name'), 'Essai')
    const limit = screen.getByTestId('web-vote-room-limit')
    expect(limit).toHaveValue(150)

    // Out of range: the field itself refuses, and nothing is sent.
    await user.clear(limit)
    await user.type(limit, '5000')
    await user.click(screen.getByTestId('web-vote-open-empty'))
    expect(limit).toBeInvalid()
    expect(requested()).not.toContain('POST /api/admin/room')

    await user.clear(limit)
    await user.type(limit, '40')
    await user.click(screen.getByTestId('web-vote-open-empty'))
    expect(bodyOf('POST /api/admin/room')).toEqual({ name: 'Essai', limit: 40 })
  })
})

describe('the room', () => {
  it('shows the name, the code in two groups, the phones and the QR code', async () => {
    await show(online())
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-status')).toHaveTextContent(
      'Connected as regie · vote.example'
    )
    expect(screen.getByTestId('web-vote-room-title')).toHaveTextContent('La nuit du dragon')
    expect(screen.getByTestId('web-vote-code')).toHaveTextContent('482 715')
    expect(screen.getByTestId('web-vote-phones')).toHaveTextContent('86 / 150 phones')
    expect(await screen.findByTestId('web-vote-qr')).toHaveAttribute(
      'src',
      'data:image/png;base64,iVBORw0KGgo='
    )
  })

  it('closes the room only after a confirmation', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-close-room'))
    expect(requested()).not.toContain('DELETE /api/admin/room')
    await user.click(screen.getByRole('button', { name: 'Close the room' }))
    expect(requested()).toContain('DELETE /api/admin/room')
  })

  it('puts the way in on the audience screen: QR code, address and code', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-qr-on-screen'))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'web-join',
      qr: 'data:image/png;base64,iVBORw0KGgo=',
      host: 'vote.example',
      code: '482715'
    })
  })
})

describe('the waiting list', () => {
  it('lists the questions, pushes one, and says where a question comes from', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    expect(screen.getByTestId('waiting-row-0')).toHaveTextContent('Le dragon est-il épargné ?')
    expect(screen.getByTestId('waiting-row-0')).toHaveTextContent('2 choices')
    expect(screen.getByTestId('waiting-row-1')).toHaveTextContent('from the MC')
    await user.click(screen.getByTestId('waiting-push-1'))
    expect(requested()).toContain('POST /api/admin/questions/12/push')
  })

  it('cannot push while a question is on the phones', async () => {
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    expect(screen.getByTestId('waiting-push-0')).toBeDisabled()
  })

  it('changes the order by sending the whole new order', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    expect(screen.getByTestId('waiting-up-0')).toBeDisabled()
    await user.click(screen.getByTestId('waiting-down-0'))
    expect(bodyOf('PUT /api/admin/waiting')).toEqual({ ids: [12, 11] })
  })

  it('adds a question after checking it here, and shows what the service still refuses', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-add'))
    await user.type(screen.getByTestId('waiting-add-text'), 'Une seule ?')
    await user.type(screen.getByTestId('waiting-add-choices'), 'Oui')
    await user.click(screen.getByTestId('waiting-add-submit'))
    expect(screen.getByTestId('waiting-add-problem')).toHaveTextContent('two choices')
    expect(requested()).not.toContain('POST /api/admin/questions')

    answers['POST /api/admin/questions'] = {
      status: 409,
      ok: false,
      data: { error: 'no_room', message: 'x' }
    }
    await user.type(screen.getByTestId('waiting-add-choices'), ' / Non')
    await user.click(screen.getByTestId('waiting-add-submit'))
    expect(bodyOf('POST /api/admin/questions')).toEqual({
      text: 'Une seule ?',
      options: ['Oui', 'Non']
    })
    expect(await screen.findByTestId('waiting-add-problem')).toHaveTextContent('No room is open.')
    // Refused: what was typed is still there to correct.
    expect(screen.getByTestId('waiting-add-text')).toHaveValue('Une seule ?')
  })

  it('edits a question in place', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('waiting-edit-button-0'))
    const text = screen.getByTestId('waiting-edit-0-text')
    expect(text).toHaveValue('Le dragon est-il épargné ?')
    expect(screen.getByTestId('waiting-edit-0-choices')).toHaveValue('Oui / Non')
    await user.clear(text)
    await user.type(text, 'Le dragon vit-il ?')
    await user.click(screen.getByTestId('waiting-edit-0-submit'))
    expect(bodyOf('PUT /api/admin/questions/11')).toEqual({
      text: 'Le dragon vit-il ?',
      options: ['Oui', 'Non']
    })
    await waitFor(() => expect(screen.queryByTestId('waiting-edit-0')).not.toBeInTheDocument())
  })

  it('the MC’s proposals are accepted as they are, rewritten, or rejected', async () => {
    const user = userEvent.setup()
    await show(
      online({
        proposals: [
          { id: 21, text: 'Une chanson ?', options: ['Oui', 'Non'] },
          { id: 22, text: 'Encore ?', options: ['Oui', 'Non'] }
        ]
      })
    )
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-proposals')).toHaveTextContent('2 new')

    await user.click(screen.getByTestId('proposal-accept-0'))
    expect(requested()).toContain('POST /api/admin/proposals/21/accept')
    expect(bodyOf('POST /api/admin/proposals/21/accept')).toBeUndefined()

    await user.click(screen.getByTestId('proposal-edit-button-1'))
    await user.clear(screen.getByTestId('proposal-edit-1-text'))
    await user.type(screen.getByTestId('proposal-edit-1-text'), 'Un rappel ?')
    await user.click(screen.getByTestId('proposal-edit-1-submit'))
    expect(bodyOf('POST /api/admin/proposals/22/accept')).toEqual({
      text: 'Un rappel ?',
      options: ['Oui', 'Non']
    })

    await user.click(screen.getByTestId('proposal-reject-0'))
    expect(requested()).toContain('POST /api/admin/proposals/21/reject')
  })

  it('a refused action is told as a notice', async () => {
    const user = userEvent.setup()
    answers['POST /api/admin/questions/11/push'] = {
      status: 409,
      ok: false,
      data: { error: 'another_open', message: 'x' }
    }
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('waiting-push-0'))
    await waitFor(() =>
      expect(notices()).toEqual([
        'Could not push the question: Another question is on the phones. Close it first.'
      ])
    )
  })
})

describe('the question on the phones', () => {
  it('shows the counts to the operator, and the share of the room that voted', async () => {
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-live-text')).toHaveTextContent('Qui porte la couronne ?')
    expect(screen.getByTestId('web-vote-votes')).toHaveTextContent('63 votes · 73 % of the room')
    expect(screen.getByTestId('web-vote-count-0')).toHaveTextContent('40')
    expect(screen.getByTestId('web-vote-count-2')).toHaveTextContent('3')
  })

  it('follows the counts as the main process sends them', async () => {
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    push(online({ question: { ...LIVE, counts: [41, 20, 3], votes: 64 } }))
    expect(screen.getByTestId('web-vote-count-0')).toHaveTextContent('41')
  })

  it('closes the vote at once, and cancels only after a confirmation', async () => {
    const user = userEvent.setup()
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-cancel-question'))
    expect(requested()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Cancel the question' }))
    expect(requested()).toEqual(['POST /api/admin/questions/12/cancel'])
    await user.click(screen.getByTestId('web-vote-close-question'))
    expect(requested()).toContain('POST /api/admin/questions/12/close')
  })

  it('puts the question on the audience screen without its counts', async () => {
    const user = userEvent.setup()
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-question-on-screen'))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'web-question',
      text: 'Qui porte la couronne ?',
      options: ['A', 'B', 'C']
    })
  })

  it('takes the question off the audience screen when it closes, and announces nothing', async () => {
    const user = userEvent.setup()
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-question-on-screen'))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())

    push(online({ question: null, lastResult: CLOSED }))
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'ambient' })
    )
  })
})

describe('the result', () => {
  it('says what was chosen, and shows it on the audience screen on request only', async () => {
    const user = userEvent.setup()
    await show(online({ lastResult: CLOSED }))
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-outcome')).toHaveTextContent('Choix : La reine Aliénor')
    expect(api.updateVoteDisplay).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('web-vote-result-on-screen'))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'choice',
      takeNumber: 1,
      bars: [
        { label: 'La reine Aliénor', level: 1 },
        { label: 'Le chevalier noir', level: 23 / 40 }
      ]
    })
  })

  it('has nothing to put on screen when nobody voted', async () => {
    await show(
      online({
        lastResult: { ...CLOSED, counts: [0, 0], votes: 0, outcome: { kind: 'none', leaders: [] } }
      })
    )
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-outcome')).toHaveTextContent('Nobody voted')
    expect(screen.getByTestId('web-vote-result-on-screen')).toBeDisabled()
  })

  it('asks the same question again as a copy in the waiting list', async () => {
    const user = userEvent.setup()
    await show(online({ lastResult: CLOSED }))
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-ask-again'))
    expect(requested()).toEqual(['POST /api/admin/questions/12/again'])
  })
})

describe('when the server does not answer', () => {
  it('says so, says what it means for the show, and keeps the last state on screen', async () => {
    const user = userEvent.setup()
    await show({ ...online({ question: LIVE }), link: 'unreachable', seenAt: Date.now() - 18_000 })
    render(<WebVoteScreen />)
    expect(screen.getByTestId('web-vote-status')).toHaveTextContent('The server does not answer')
    const banner = screen.getByTestId('web-vote-unreachable')
    expect(banner).toHaveTextContent('The phones are not affected')
    expect(banner).toHaveTextContent('Last seen 18 s ago')
    expect(screen.getByTestId('web-vote-live-text')).toBeInTheDocument()

    await user.click(within(banner).getByTestId('web-vote-try-now'))
    expect(api.refreshWebVote).toHaveBeenCalledTimes(1)
  })

  it('leaves what is on the audience screen alone: it may still be true', async () => {
    const user = userEvent.setup()
    await show(online({ question: LIVE }))
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-question-on-screen'))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    const calls = api.updateVoteDisplay.mock.calls.length
    push({ ...online({ question: null }), link: 'unreachable' })
    expect(api.updateVoteDisplay.mock.calls.length).toBe(calls)
  })
})

describe('signing out', () => {
  it('asks the main process', async () => {
    const user = userEvent.setup()
    await show(online())
    render(<WebVoteScreen />)
    await user.click(screen.getByTestId('web-vote-sign-out'))
    expect(api.webVoteSignOut).toHaveBeenCalledTimes(1)
  })
})

describe('the strip', () => {
  it('is not there without a room', async () => {
    await show(online({ room: null }))
    const { container } = render(<WebVoteStrip onOpen={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says what is on the phones, closes the vote, and opens the panel', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    await show(online({ question: LIVE }))
    render(<WebVoteStrip onOpen={onOpen} />)
    expect(screen.getByTestId('web-vote-strip')).toHaveTextContent('482 715 · 86 / 150')
    expect(screen.getByTestId('web-vote-strip-question')).toHaveTextContent(
      'Qui porte la couronne ? · 63 votes'
    )
    await user.click(screen.getByTestId('web-vote-strip-close'))
    expect(requested()).toEqual(['POST /api/admin/questions/12/close'])
    await user.click(screen.getByTestId('web-vote-strip-open'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})
