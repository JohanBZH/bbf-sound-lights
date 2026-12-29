// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import AudienceScreenButton from './AudienceScreenButton'
import { useAppStore } from '../store/appStore'
import { initialAmbientState } from '../store/ambientSlice'
import { initialSoundcheckState } from '../store/soundcheckSlice'
import { initialTargetState } from '../store/targetSlice'
import { resetAudienceScreen } from '../soundcheck/audienceScreen'

let api: Record<string, ReturnType<typeof vi.fn>>
// What the main process would send: the window opened or closed.
let tell: (open: boolean) => void
let stopListening: ReturnType<typeof vi.fn>

const button = (): HTMLElement => screen.getByRole('button', { name: 'Audience screen' })

beforeEach(() => {
  stopListening = vi.fn()
  tell = () => {
    throw new Error('nothing is listening')
  }
  api = {
    isVoteDisplayOpen: vi.fn(() => Promise.resolve(false)),
    onVoteDisplayOpen: vi.fn((listener: (open: boolean) => void) => {
      tell = (open) => act(() => listener(open))
      return stopListening
    }),
    updateVoteDisplay: vi.fn(() => Promise.resolve()),
    openVoteDisplay: vi.fn(() => Promise.resolve()),
    closeVoteDisplay: vi.fn(() => Promise.resolve())
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  resetAudienceScreen()
  act(() => {
    useAppStore.setState({
      ambient: initialAmbientState,
      soundcheck: initialSoundcheckState,
      target: initialTargetState,
      notices: []
    })
  })
})

afterEach(cleanup)

describe('AudienceScreenButton', () => {
  it('has an icon and no text, and says the screen is closed', async () => {
    render(<AudienceScreenButton />)
    await waitFor(() => expect(api.isVoteDisplayOpen).toHaveBeenCalled())

    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(button()).toHaveTextContent('')
    expect(button().querySelector('svg')).toHaveClass('lucide-monitor-off')
  })

  it('opens the screen on the ambiance when nothing is in progress', async () => {
    const user = userEvent.setup()
    render(<AudienceScreenButton />)

    await user.click(button())

    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalledTimes(1))
    expect(api.updateVoteDisplay).toHaveBeenLastCalledWith({
      phase: 'ambient',
      path: null,
      fit: 'cover'
    })
    expect(api.closeVoteDisplay).not.toHaveBeenCalled()
  })

  it('opens the screen on the vote in progress', async () => {
    act(() => useAppStore.getState().newVote(2, new Date(), ['Dragon', 'Licorne']))
    const user = userEvent.setup()
    render(<AudienceScreenButton />)

    await user.click(button())

    await waitFor(() => expect(api.openVoteDisplay).toHaveBeenCalledTimes(1))
    expect(api.updateVoteDisplay.mock.calls.at(-1)?.[0].phase).not.toBe('ambient')
  })

  it('changes look when the main process says the window is open, and closes it on a click', async () => {
    const user = userEvent.setup()
    render(<AudienceScreenButton />)
    await waitFor(() => expect(api.isVoteDisplayOpen).toHaveBeenCalled())

    tell(true)

    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(button()).toHaveAttribute('data-open', 'true')
    expect(button().querySelector('svg')).toHaveClass('lucide-monitor')

    await user.click(button())
    expect(api.closeVoteDisplay).toHaveBeenCalledTimes(1)
    expect(api.openVoteDisplay).not.toHaveBeenCalled()

    // The button does not decide by itself that the window is gone: it waits to be told,
    // which is also how it follows a window closed from its title bar or with Escape.
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    tell(false)
    expect(button()).toHaveAttribute('aria-pressed', 'false')
  })

  it('knows a window that was already open when it appears', async () => {
    api.isVoteDisplayOpen.mockResolvedValue(true)
    render(<AudienceScreenButton />)
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'true'))
  })

  it('believes an event over an older answer to its first question', async () => {
    let answer: (open: boolean) => void = () => {}
    api.isVoteDisplayOpen.mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)))
    render(<AudienceScreenButton />)

    tell(true)
    await act(async () => answer(false))

    expect(button()).toHaveAttribute('aria-pressed', 'true')
  })

  it('reports a failure to open instead of throwing, and stops listening when removed', async () => {
    api.openVoteDisplay.mockRejectedValue(new Error('no display'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const { unmount } = render(<AudienceScreenButton />)

    await user.click(button())
    await waitFor(() => expect(useAppStore.getState().notices).toHaveLength(1))

    unmount()
    expect(stopListening).toHaveBeenCalledTimes(1)
  })
})
