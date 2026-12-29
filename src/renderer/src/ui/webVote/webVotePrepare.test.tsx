// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import WebVotePrepare from './WebVotePrepare'
import WebVoteHistory from './WebVoteHistory'
import { useAppStore } from '../../store/appStore'
import type { Programme, WebVoteAnswer } from '../../../../shared/types/webVote'

// The programmes live on the server: this stand-in keeps them the way the service does, so
// that a test can save one and find it in the list afterwards.

let programmes: Programme[]
let calls: { route: string; body: unknown }[]
let refuse: Record<string, WebVoteAnswer | null>
let history: unknown

const ok = (data: unknown): WebVoteAnswer => ({ status: 200, ok: true, data })

function service(method: string, path: string, body?: unknown): Promise<WebVoteAnswer | null> {
  const route = `${method} ${path}`
  calls.push({ route, body })
  if (route in refuse) return Promise.resolve(refuse[route])
  const id = Number(path.split('/').pop())
  const content = body as Omit<Programme, 'id' | 'updatedAt'>
  if (route === 'GET /api/admin/programmes') {
    return Promise.resolve(
      ok({ programmes: programmes.map((one) => ({ ...one, questions: one.questions.length })) })
    )
  }
  if (route === 'POST /api/admin/programmes') {
    const made = { ...content, id: 10 + programmes.length, updatedAt: '' }
    programmes.push(made)
    return Promise.resolve(ok(made))
  }
  if (method === 'GET' && path.startsWith('/api/admin/programmes/')) {
    return Promise.resolve(ok(programmes.find((one) => one.id === id)))
  }
  if (method === 'PUT' && path.startsWith('/api/admin/programmes/')) {
    programmes = programmes.map((one) => (one.id === id ? { ...one, ...content } : one))
    return Promise.resolve(ok(programmes.find((one) => one.id === id)))
  }
  if (method === 'DELETE' && path.startsWith('/api/admin/programmes/')) {
    programmes = programmes.filter((one) => one.id !== id)
    return Promise.resolve({ status: 204, ok: true, data: null })
  }
  if (route === 'GET /api/admin/history') return Promise.resolve(ok(history))
  return Promise.resolve(ok({}))
}

const routes = (): string[] => calls.map((call) => call.route)
const bodyOf = (route: string): unknown => calls.find((call) => call.route === route)?.body

beforeEach(() => {
  programmes = [
    {
      id: 3,
      name: 'La nuit du dragon',
      limit: 150,
      questions: [
        { text: 'Le dragon est-il épargné ?', options: ['Oui', 'Non'] },
        { text: 'Qui porte la couronne ?', options: ['La reine', 'Le chevalier'] }
      ],
      updatedAt: ''
    }
  ]
  calls = []
  refuse = {}
  history = { shows: [] }
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { webVoteRequest: vi.fn(service) }
  })
  act(() => {
    useAppStore.setState({ notices: [] })
  })
})

afterEach(cleanup)

async function openFirst(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByTestId('web-vote-programme-3'))
  await waitFor(() =>
    expect(screen.getByTestId('web-vote-programme-name')).toHaveValue('La nuit du dragon')
  )
}

describe('WebVotePrepare', () => {
  it('lists the programmes the server holds', async () => {
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    expect(await screen.findByTestId('web-vote-programme-3')).toHaveTextContent(
      'La nuit du dragon2 questions · limit 150'
    )
    expect(screen.getByTestId('web-vote-programme-none')).toBeInTheDocument()
  })

  it('opens a programme in the editor, saved and unchanged', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await openFirst(user)
    expect(screen.getByTestId('programme-question-1')).toHaveTextContent('Qui porte la couronne ?')
    expect(screen.getByTestId('web-vote-programme-dirty')).toHaveTextContent('Saved.')
    expect(screen.getByTestId('web-vote-programme-save')).toBeDisabled()
    expect(screen.getByTestId('web-vote-open-with')).toBeEnabled()
  })

  it('changes nothing on the server until Save, then replaces the programme as a whole', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await openFirst(user)

    await user.click(screen.getByTestId('programme-question-remove-0'))
    await user.type(screen.getByTestId('programme-question-add-text'), 'Une chanson ?')
    await user.type(screen.getByTestId('programme-question-add-choices'), 'Oui / Non')
    await user.click(screen.getByTestId('programme-question-add-submit'))

    expect(screen.getByTestId('web-vote-programme-dirty')).toHaveTextContent('Changes not saved.')
    // Opening a room with something else than what is on screen would be a trap.
    expect(screen.getByTestId('web-vote-open-with')).toBeDisabled()
    expect(routes().filter((route) => route.startsWith('PUT'))).toEqual([])

    await user.click(screen.getByTestId('web-vote-programme-save'))
    await waitFor(() =>
      expect(screen.getByTestId('web-vote-programme-dirty')).toHaveTextContent('Saved.')
    )
    expect(bodyOf('PUT /api/admin/programmes/3')).toEqual({
      name: 'La nuit du dragon',
      limit: 150,
      questions: [
        { text: 'Qui porte la couronne ?', options: ['La reine', 'Le chevalier'] },
        { text: 'Une chanson ?', options: ['Oui', 'Non'] }
      ]
    })
  })

  it('creates a new programme, which then appears in the list', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await user.click(screen.getByTestId('web-vote-programme-new'))
    expect(screen.getByTestId('web-vote-programme-dirty')).toHaveTextContent('Not saved yet.')

    await user.click(screen.getByTestId('web-vote-programme-save'))
    expect(screen.getByTestId('web-vote-programme-problem')).toHaveTextContent('name')
    expect(routes()).not.toContain('POST /api/admin/programmes')

    await user.type(screen.getByTestId('web-vote-programme-name'), '  Matinée ')
    await user.click(screen.getByTestId('web-vote-programme-save'))
    expect(await screen.findByTestId('web-vote-programme-11')).toHaveTextContent('Matinée')
    expect(bodyOf('POST /api/admin/programmes')).toEqual({
      name: 'Matinée',
      limit: 150,
      questions: []
    })
  })

  it('shows what the server refuses, and keeps the editor as it is', async () => {
    const user = userEvent.setup()
    refuse['POST /api/admin/programmes'] = {
      status: 409,
      ok: false,
      data: { error: 'name_taken', message: 'x' }
    }
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await user.click(screen.getByTestId('web-vote-programme-new'))
    await user.type(screen.getByTestId('web-vote-programme-name'), 'La nuit du dragon')
    await user.click(screen.getByTestId('web-vote-programme-save'))
    expect(await screen.findByTestId('web-vote-programme-problem')).toHaveTextContent(
      'This name is already used.'
    )
    expect(screen.getByTestId('web-vote-programme-name')).toHaveValue('La nuit du dragon')
  })

  it('asks before dropping unsaved changes', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await openFirst(user)
    await user.type(screen.getByTestId('web-vote-programme-name'), ' (bis)')

    await user.click(screen.getByTestId('web-vote-programme-new'))
    expect(screen.getByTestId('web-vote-programme-name')).toHaveValue('La nuit du dragon (bis)')
    await user.click(screen.getByRole('button', { name: 'Drop the changes' }))
    await waitFor(() => expect(screen.getByTestId('web-vote-programme-name')).toHaveValue(''))
  })

  it('reorders and edits the questions in the editor', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await openFirst(user)
    await user.click(
      screen.getByTestId('programme-question-0').querySelector('[aria-label="Move down"]')!
    )
    expect(screen.getByTestId('programme-question-0')).toHaveTextContent('Qui porte la couronne ?')

    await user.click(screen.getByTestId('programme-question-edit-button-0'))
    await user.type(screen.getByTestId('programme-question-edit-0-choices'), ' / Personne')
    await user.click(screen.getByTestId('programme-question-edit-0-submit'))
    expect(screen.getByTestId('programme-question-0')).toHaveTextContent('3 choices')
  })

  it('deletes a programme after a confirmation', async () => {
    const user = userEvent.setup()
    render(<WebVotePrepare roomOpen={false} onOpened={() => {}} />)
    await openFirst(user)
    await user.click(screen.getByTestId('web-vote-programme-delete'))
    expect(routes()).not.toContain('DELETE /api/admin/programmes/3')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(screen.queryByTestId('web-vote-programme-3')).not.toBeInTheDocument()
    )
    expect(screen.getByTestId('web-vote-programme-none')).toBeInTheDocument()
  })

  it('opens the room with the programme, and says so to its owner', async () => {
    const user = userEvent.setup()
    const onOpened = vi.fn()
    render(<WebVotePrepare roomOpen={false} onOpened={onOpened} />)
    await openFirst(user)
    await user.click(screen.getByTestId('web-vote-open-with'))
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1))
    expect(bodyOf('POST /api/admin/room')).toEqual({ programme: 3 })
  })

  it('does not offer to open a room while one is open', async () => {
    render(<WebVotePrepare roomOpen onOpened={() => {}} />)
    await screen.findByTestId('web-vote-programme-3')
    expect(screen.queryByTestId('web-vote-open-with')).not.toBeInTheDocument()
    expect(screen.getByTestId('web-vote-tonight')).toHaveTextContent('A room is open')
  })
})

describe('WebVoteHistory', () => {
  it('lists the shows with what was chosen in each question', async () => {
    history = {
      shows: [
        {
          id: 2,
          name: 'La nuit du dragon',
          openedAt: '2026-12-29T19:30:00Z',
          closedAt: '2026-12-29T22:00:00Z',
          questions: [
            {
              id: 1,
              text: 'Qui porte la couronne ?',
              options: ['La reine', 'Le chevalier'],
              status: 'closed',
              counts: [40, 23],
              votes: 63,
              outcome: { kind: 'winner', leaders: [0] },
              closedAt: '2026-12-29T20:00:00Z'
            },
            {
              id: 2,
              text: 'Encore ?',
              options: ['Oui', 'Non'],
              status: 'cancelled',
              counts: [0, 0],
              votes: 0,
              outcome: null,
              closedAt: null
            }
          ]
        }
      ]
    }
    render(<WebVoteHistory />)
    const show = await screen.findByTestId('web-vote-show-0')
    expect(show).toHaveTextContent('La nuit du dragon')
    expect(show).toHaveTextContent('2 questions')
    expect(show).toHaveTextContent('Choix : La reine · 63 votes')
    expect(show).toHaveTextContent('Cancelled')
  })

  it('says when it could not be read, and reads again on request', async () => {
    const user = userEvent.setup()
    refuse['GET /api/admin/history'] = null
    render(<WebVoteHistory />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The server does not answer.')

    delete refuse['GET /api/admin/history']
    await user.click(screen.getByTestId('web-vote-history-reload'))
    expect(await screen.findByText('No room has been opened yet.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
