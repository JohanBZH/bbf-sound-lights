// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import TargetPanel from './TargetPanel'
import NotesVotePanel from './NotesVotePanel'
import { useAppStore } from '../store/appStore'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import { initialTargetState } from '../store/targetSlice'
import { resetTargetController } from '../soundcheck/targetController'
import { resetAudienceScreen } from '../soundcheck/audienceScreen'
import type { MeterStatus } from '../../../shared/types/soundcheck'
import type { TargetSettings } from '../../../shared/types/target'

// 40 dB wide: -30 dBFS is 50 points. The band is 40 to 60 points.
const SCALE = { bottomDbfs: -50, topDbfs: -10 }
const SETTINGS: TargetSettings = {
  centre: 50,
  width: 20,
  practiceSeconds: 5,
  recordingSeconds: 10,
  passPercent: 60
}
const RUNNING: MeterStatus = {
  state: 'running',
  preferred: 'usb',
  activeDevice: { id: 'usb-1', name: 'Nor-Tec', kind: 'usb' },
  fallback: false,
  error: null
}

let api: Record<string, ReturnType<typeof vi.fn>>

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const field = (key: keyof TargetSettings): HTMLInputElement =>
  screen.getByTestId(`target-${key}`) as HTMLInputElement

function recordResult(inside: number, outside: number): void {
  act(() => {
    store().targetStarted(SCALE)
    store().targetCountdown(1)
    store().targetRecording()
    for (let i = 0; i < inside; i++) store().setFastLevel(-30)
    for (let i = 0; i < outside; i++) store().setFastLevel(-45)
    store().targetFinished()
  })
}

beforeEach(() => {
  api = {
    setTargetSettings: vi.fn((settings: TargetSettings) => Promise.resolve(settings)),
    updateVoteDisplay: vi.fn(() => Promise.resolve()),
    openVoteDisplay: vi.fn(() => Promise.resolve())
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  resetTargetController()
  resetAudienceScreen()
  act(() => {
    useAppStore.setState({
      soundcheck: initialSoundcheckState,
      target: initialTargetState,
      micEnabled: false
    })
    store().setSoundcheckSettings({ device: 'usb', scale: SCALE })
    store().setMeterStatus(RUNNING)
    store().setTargetSettings(SETTINGS)
  })
})

afterEach(() => {
  cleanup()
  resetTargetController()
})

describe('TargetPanel settings', () => {
  it('shows the current settings and the band they give', () => {
    render(<TargetPanel />)
    expect(field('centre')).toHaveValue(50)
    expect(field('width')).toHaveValue(20)
    expect(field('practiceSeconds')).toHaveValue(5)
    expect(field('recordingSeconds')).toHaveValue(10)
    expect(field('passPercent')).toHaveValue(60)
    expect(screen.getByTestId('target-band')).toHaveTextContent('Target 40 to 60')
  })

  it('saves a field when it is left, and moves the band', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.clear(field('centre'))
    await user.type(field('centre'), '70')
    // Nothing is saved while typing.
    expect(api.setTargetSettings).not.toHaveBeenCalled()
    await user.tab()
    expect(api.setTargetSettings).toHaveBeenCalledWith({ ...SETTINGS, centre: 70 })
    await waitFor(() =>
      expect(screen.getByTestId('target-band')).toHaveTextContent('Target 60 to 80')
    )
  })

  it('saves a field on Enter', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.clear(field('passPercent'))
    await user.type(field('passPercent'), '80{Enter}')
    expect(api.setTargetSettings).toHaveBeenCalledWith({ ...SETTINGS, passPercent: 80 })
  })

  it('shows a value as it was saved when it was outside its limits', async () => {
    const user = userEvent.setup()
    // Like the main process: what comes back is inside the limits.
    api.setTargetSettings.mockImplementation((settings: TargetSettings) =>
      Promise.resolve({ ...settings, centre: Math.min(100, settings.centre) })
    )
    render(<TargetPanel />)
    await user.clear(field('centre'))
    await user.type(field('centre'), '250')
    await user.tab()
    await waitFor(() => expect(field('centre')).toHaveValue(100))
  })

  it('goes back to the saved value when a field is left empty, without saving', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.clear(field('width'))
    await user.tab()
    expect(field('width')).toHaveValue(20)
    expect(api.setTargetSettings).not.toHaveBeenCalled()
  })

  it('does not save a field that was left unchanged', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.click(field('width'))
    await user.tab()
    await user.clear(field('centre'))
    await user.type(field('centre'), '50')
    await user.tab()
    expect(api.setTargetSettings).not.toHaveBeenCalled()
  })

  it('locks the fields during an attempt', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.click(screen.getByTestId('target-start'))
    for (const key of Object.keys(SETTINGS) as (keyof TargetSettings)[]) {
      expect(field(key)).toBeDisabled()
    }
    await user.click(screen.getByTestId('target-stop'))
    expect(field('centre')).toBeEnabled()
  })
})

describe('TargetPanel gauge', () => {
  it('shows the level in points and whether it is in the target', () => {
    render(<TargetPanel />)
    expect(screen.getByTestId('target-level')).toHaveTextContent('--')
    expect(screen.getByTestId('target-gauge')).toHaveAttribute('data-inside', 'false')

    act(() => store().setFastLevel(-30))
    expect(screen.getByTestId('target-level')).toHaveTextContent('50')
    expect(screen.getByTestId('target-gauge')).toHaveAttribute('data-inside', 'true')

    act(() => store().setFastLevel(-42))
    expect(screen.getByTestId('target-level')).toHaveTextContent('20')
    expect(screen.getByTestId('target-gauge')).toHaveAttribute('data-inside', 'false')
  })
})

describe('TargetPanel attempt', () => {
  it('cannot start without a running meter, and says why', () => {
    act(() => store().setMeterStatus({ ...RUNNING, state: 'starting' }))
    render(<TargetPanel />)
    expect(screen.getByTestId('target-start')).toBeDisabled()
    expect(screen.getByTestId('target-start')).toHaveAttribute(
      'title',
      'The level meter is not running'
    )
  })

  it('starts, says where the attempt is, and stops', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    expect(screen.queryByTestId('target-status')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('target-start'))
    expect(screen.getByTestId('target-status')).toHaveTextContent('Practice')
    expect(screen.queryByTestId('target-start')).not.toBeInTheDocument()

    act(() => store().targetCountdown(2))
    expect(screen.getByTestId('target-status')).toHaveTextContent('Recording starts in 2.')

    act(() => {
      store().targetRecording()
      store().setFastLevel(-30)
      store().setFastLevel(-30)
      store().setFastLevel(-30)
      store().setFastLevel(-45)
    })
    expect(screen.getByTestId('target-status')).toHaveTextContent('75 % in the target so far')

    await user.click(screen.getByTestId('target-stop'))
    expect(store().target.phase).toBe('idle')
    expect(screen.getByTestId('target-start')).toBeInTheDocument()
  })

  it('shows a passed result with its percentage and the rule, and clears it', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    recordResult(7, 3)
    const result = screen.getByTestId('target-result')
    expect(result).toHaveAttribute('data-passed', 'true')
    expect(result).toHaveTextContent('Passed')
    expect(result).toHaveTextContent('70 % of the recording in the target (needs 60 %)')

    await user.click(screen.getByRole('button', { name: 'Clear the result' }))
    expect(screen.queryByTestId('target-result')).not.toBeInTheDocument()
    expect(store().target.phase).toBe('idle')
  })

  it('shows a missed result', () => {
    render(<TargetPanel />)
    recordResult(5, 5)
    const result = screen.getByTestId('target-result')
    expect(result).toHaveAttribute('data-passed', 'false')
    expect(result).toHaveTextContent('Missed')
    expect(result).toHaveTextContent('50 %')
  })

  it('explains a cancelled attempt, until dismissed', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    act(() => {
      store().targetStarted(SCALE)
      store().targetStopped('meter-lost')
    })
    expect(screen.getByTestId('target-notice')).toHaveTextContent('The sound meter stopped')
    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByTestId('target-notice')).not.toBeInTheDocument()
  })

  it('opens the audience screen on the target', async () => {
    const user = userEvent.setup()
    render(<TargetPanel />)
    await user.click(screen.getByRole('button', { name: /show on screen/i }))
    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalled())
    expect(api.updateVoteDisplay).toHaveBeenCalledWith({
      phase: 'target-ready',
      gauge: { level: null, low: 0.4, high: 0.6, inside: false, heat: 0 }
    })
  })
})

describe('NotesVotePanel', () => {
  it('has a Cible tab next to Notes and Vote', async () => {
    const user = userEvent.setup()
    render(<NotesVotePanel />)
    await user.click(screen.getByRole('tab', { name: 'Cible' }))
    expect(screen.getByTestId('target-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('notes-panel')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Applaudimètre' }))
    expect(screen.getByTestId('vote-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('target-panel')).not.toBeInTheDocument()
  })
})
