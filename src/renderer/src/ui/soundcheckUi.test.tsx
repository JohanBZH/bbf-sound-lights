// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import VotePanel from './VotePanel'
import NotesVotePanel from './NotesVotePanel'
import LiveLevel from './LiveLevel'
import MicToggleButton from './MicToggleButton'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import type { MeterStatus, TakeResult, Vote } from '../../../shared/types/soundcheck'

afterEach(cleanup)

const running: MeterStatus = {
  state: 'running',
  preferred: 'usb',
  activeDevice: { id: 'usb-1', name: 'Nor-Tec', kind: 'usb' },
  fallback: false,
  error: null
}

let api: Record<string, ReturnType<typeof vi.fn>>
let nextResult: TakeResult

function store(): ReturnType<typeof useAppStore.getState> {
  return useAppStore.getState()
}

function recordTake(maxDbfs: number, clipped = false): void {
  act(() => {
    store().takeStarted()
    store().takeFinished(
      { maxDbfs, durationMs: 4000, clipped, device: running.activeDevice },
      new Date()
    )
  })
}

beforeEach(() => {
  nextResult = { maxDbfs: -20, durationMs: 4000, clipped: false, device: running.activeDevice }
  api = {
    startTake: vi.fn(() => Promise.resolve()),
    stopTake: vi.fn(() => Promise.resolve(nextResult)),
    writeVote: vi.fn(() => Promise.resolve()),
    updateVoteDisplay: vi.fn(() => Promise.resolve()),
    openVoteDisplay: vi.fn(() => Promise.resolve())
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  act(() => {
    useAppStore.setState({ soundcheck: initialSoundcheckState, micEnabled: false })
    store().setSoundcheckSettings({ device: 'usb', scale: { bottomDbfs: -50, topDbfs: -10 } })
    store().setMeterStatus(running)
  })
})

describe('VotePanel', () => {
  it('creates a vote without opening the screen, then shows it from Show on screen', async () => {
    const user = userEvent.setup()
    render(<VotePanel />)
    expect(screen.getByLabelText('Vote 1 label')).toHaveValue('1')
    expect(screen.getByLabelText('Vote 2 label')).toHaveValue('2')
    expect(screen.queryByRole('button', { name: /show on screen/i })).not.toBeInTheDocument()

    const input = screen.getByLabelText('Number of takes')
    await user.clear(input)
    await user.type(input, '4')
    await user.click(screen.getByRole('button', { name: /new vote/i }))

    expect(screen.getAllByTestId(/^vote-take-/)).toHaveLength(4)
    expect(screen.getByTestId('vote-start')).toHaveTextContent('Start take 1')
    expect(api.openVoteDisplay).not.toHaveBeenCalled()

    const showOnScreen = screen.getByRole('button', { name: /show on screen/i })
    await user.click(showOnScreen)
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
  })

  it('uses free-text vote labels and updates the current vote as they are edited', async () => {
    const user = userEvent.setup()
    render(<VotePanel />)
    const firstLabel = screen.getByLabelText('Vote 1 label')
    const secondLabel = screen.getByLabelText('Vote 2 label')
    await user.clear(firstLabel)
    await user.type(firstLabel, 'Pizza')
    await user.clear(secondLabel)
    await user.type(secondLabel, 'Sushi')

    await user.click(screen.getByRole('button', { name: /new vote/i }))
    expect(store().soundcheck.vote?.labels).toEqual(['Pizza', 'Sushi'])
    expect(screen.getByTestId('vote-take-1')).toHaveTextContent('Pizza')
    expect(screen.getByTestId('vote-take-2')).toHaveTextContent('Sushi')

    const updatedFirstLabel = screen.getByLabelText('Vote 1 label')
    await user.clear(updatedFirstLabel)
    await user.type(updatedFirstLabel, 'Tacos')
    expect(store().soundcheck.vote?.labels?.[0]).toBe('Tacos')
    expect(screen.getByTestId('vote-take-1')).toHaveTextContent('Tacos')
  })

  it('runs a take end to end: start, stop, result stored and written', async () => {
    const user = userEvent.setup()
    act(() => store().newVote(2, new Date()))
    render(<VotePanel />)

    await user.click(screen.getByTestId('vote-start'))
    expect(api.startTake).toHaveBeenCalled()
    await user.click(screen.getByTestId('vote-stop'))

    expect(api.writeVote).toHaveBeenCalled()
    expect(screen.getByTestId('vote-take-1')).toHaveTextContent('75')
    expect(screen.getByTestId('vote-start')).toHaveTextContent('Start take 2')
  })

  it('ranks by dBFS, shows the gap and the winner once complete', () => {
    act(() => store().newVote(2, new Date()))
    recordTake(-30)
    recordTake(-12)
    render(<VotePanel />)

    const loser = screen.getByTestId('vote-take-1')
    expect(loser).toHaveTextContent('-18.0 dB')
    expect(loser).toHaveTextContent('#2')
    expect(within(screen.getByTestId('vote-take-2')).getByLabelText('Winner')).toBeInTheDocument()
  })

  it('warns when the top two are too close to call, and flags clipped takes', () => {
    act(() => store().newVote(2, new Date()))
    recordTake(-20.0)
    recordTake(-20.4, true)
    render(<VotePanel />)

    expect(screen.getByTestId('vote-too-close')).toBeInTheDocument()
    expect(screen.getByText(/clipped: take 2/i)).toBeInTheDocument()
  })

  it('asks before replacing a take that already has a result', async () => {
    const user = userEvent.setup()
    act(() => store().newVote(2, new Date()))
    recordTake(-25)
    act(() => store().selectTake(0))
    render(<VotePanel />)

    await user.click(screen.getByTestId('vote-start'))
    expect(api.startTake).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /record again/i }))
    expect(api.startTake).toHaveBeenCalled()
  })

  it('shows the too-short notice', async () => {
    nextResult = { ...nextResult, maxDbfs: null }
    const user = userEvent.setup()
    act(() => store().newVote(2, new Date()))
    render(<VotePanel />)
    await user.click(screen.getByTestId('vote-start'))
    await user.click(screen.getByTestId('vote-stop'))
    expect(screen.getByTestId('vote-notice')).toHaveTextContent(/too short/i)
  })

  it('disables Start while the meter is not running', () => {
    act(() => {
      store().newVote(2, new Date())
      store().setMeterStatus({ ...running, state: 'unavailable', activeDevice: null })
    })
    render(<VotePanel />)
    expect(screen.getByTestId('vote-start')).toBeDisabled()
  })

  it('lists previous votes compactly with their winner', () => {
    const past: Vote = {
      id: 'p',
      createdAt: '2026-10-19T19:00:00.000Z',
      scale: { bottomDbfs: -50, topDbfs: -10 },
      takes: [
        {
          maxDbfs: -30,
          durationMs: 1,
          clipped: false,
          deviceKind: 'usb',
          deviceName: null,
          recordedAt: ''
        },
        {
          maxDbfs: -14,
          durationMs: 1,
          clipped: false,
          deviceKind: 'usb',
          deviceName: null,
          recordedAt: ''
        }
      ]
    }
    act(() => store().restoreVotes([past]))
    render(<VotePanel />)
    expect(screen.getByRole('list', { name: 'Previous votes' })).toHaveTextContent(
      'Take 2 won (90)'
    )
  })
})

describe('NotesVotePanel', () => {
  it('starts on Notes and switches to the Vote tab', async () => {
    const user = userEvent.setup()
    render(<NotesVotePanel />)
    expect(screen.getByTestId('notes-panel')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Applaudimètre' }))
    expect(screen.getByTestId('vote-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('notes-panel')).not.toBeInTheDocument()
  })
})

describe('LiveLevel', () => {
  it('shows the live score and, during a take, the take number and running max', () => {
    act(() =>
      store().setLevelReport({
        windowDbfs: -30,
        takeActive: false,
        takeMaxDbfs: null,
        takeElapsedMs: 0,
        takeClipped: false,
        clippedRecently: true
      })
    )
    render(<LiveLevel />)
    expect(screen.getByTestId('live-level-score')).toHaveTextContent('50')
    expect(screen.getByLabelText('Clipping')).toBeInTheDocument()

    act(() => {
      store().newVote(3, new Date())
      store().takeStarted()
      store().setLevelReport({
        windowDbfs: -20,
        takeActive: true,
        takeMaxDbfs: -14,
        takeElapsedMs: 2500,
        takeClipped: false,
        clippedRecently: false
      })
    })
    expect(screen.getByTestId('live-level-take')).toHaveTextContent('T1')
    expect(screen.getByTestId('live-level-take-max')).toHaveTextContent('max 90')
  })

  it('says the meter is off when unavailable', () => {
    act(() => store().setMeterStatus({ ...running, state: 'unavailable', activeDevice: null }))
    render(<LiveLevel />)
    expect(screen.getByTestId('live-level')).toHaveTextContent('Meter off')
  })
})

describe('MicToggleButton', () => {
  it('toggles the mic and is locked while a take records', async () => {
    const user = userEvent.setup()
    render(<MicToggleButton />)
    const button = screen.getByTestId('mic-toggle')
    await user.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')

    act(() => {
      store().newVote(2, new Date())
      store().takeStarted()
    })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', 'Mic muted while a take records')
  })

  it('tells when channel B is faded out by the crossfader', async () => {
    const user = userEvent.setup()
    act(() => store().setCrossfader(0))
    render(<MicToggleButton />)
    await user.click(screen.getByTestId('mic-toggle'))
    expect(screen.getByTestId('mic-toggle')).toHaveAttribute(
      'title',
      'Mic on, but channel B is faded out'
    )
  })
})
