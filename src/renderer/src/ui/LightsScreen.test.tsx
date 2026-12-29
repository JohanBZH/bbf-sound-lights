// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import LightsScreen from './LightsScreen'
import { useAppStore } from '../store/appStore'
import type { LightLinkStatus, LightsSettings } from '../../../shared/types/lights'

const ADDRESS = '192.168.77.10'
const THERE: LightLinkStatus = {
  reachable: true,
  device: { version: '16.1.0', name: 'Scène', ledCount: 30, signal: 78, live: false }
}
const AWAY: LightLinkStatus = { reachable: false, error: 'no answer within 2000 ms' }

let saved: LightsSettings
let link: LightLinkStatus
let api: Record<string, ReturnType<typeof vi.fn>>

const frame = (): HTMLElement | null => screen.queryByTestId('lights-frame')
const message = (): HTMLElement => screen.getByTestId('lights-message')

beforeEach(() => {
  saved = { address: ADDRESS, height: 420 }
  link = THERE
  api = {
    getLightsSettings: vi.fn(() => Promise.resolve(saved)),
    // Like the main process: what is not an address is saved as none.
    setLightsSettings: vi.fn((changes: Partial<LightsSettings>) => {
      saved = { ...saved, ...changes, address: (changes.address ?? saved.address).trim() }
      return Promise.resolve(saved)
    }),
    getLightsStatus: vi.fn(() => Promise.resolve(saved.address ? link : null))
  }
  Object.defineProperty(window, 'api', { configurable: true, value: api })
  act(() => {
    useAppStore.setState({ notices: [] })
  })
})

afterEach(cleanup)

describe('LightsScreen', () => {
  it('asks for an address when none is saved, and asks the device nothing', async () => {
    saved = { address: '', height: 420 }
    render(<LightsScreen />)
    await waitFor(() => expect(message()).toHaveTextContent('Enter the address'))
    expect(frame()).toBeNull()
    expect(api.getLightsStatus).not.toHaveBeenCalled()
  })

  it("shows WLED's own page once the device answers", async () => {
    render(<LightsScreen />)
    await waitFor(() => expect(frame()).toHaveAttribute('src', `http://${ADDRESS}/`))
    expect(screen.getByTestId('lights-status')).toHaveTextContent('Scène · 16.1.0 · signal 78 %')
    expect(screen.getByTestId('lights-address')).toHaveValue(ADDRESS)
  })

  it('keeps the page from navigating the app, and lets it keep its own origin', async () => {
    render(<LightsScreen />)
    await waitFor(() => expect(frame()).not.toBeNull())
    const allowed = frame()!.getAttribute('sandbox')!.split(' ')
    expect(allowed).toContain('allow-scripts')
    expect(allowed).toContain('allow-same-origin')
    expect(allowed.filter((token) => token.startsWith('allow-top-navigation'))).toEqual([])
  })

  it('says why when the device does not answer, and shows no page', async () => {
    link = AWAY
    render(<LightsScreen />)
    await waitFor(() =>
      expect(message()).toHaveTextContent(`No WLED at ${ADDRESS} (no answer within 2000 ms)`)
    )
    expect(frame()).toBeNull()
    expect(screen.getByTestId('lights-status')).toHaveTextContent('Not reachable')
  })

  it('shows the page by itself when the device comes up', async () => {
    link = AWAY
    render(<LightsScreen pollMs={20} />)
    await waitFor(() => expect(message()).toHaveTextContent('No WLED'))
    link = THERE
    await waitFor(() => expect(frame()).not.toBeNull())
  })

  it('keeps the page when the device drops out, and says so', async () => {
    render(<LightsScreen pollMs={20} />)
    await waitFor(() => expect(frame()).not.toBeNull())
    const before = frame()
    link = AWAY
    await waitFor(() =>
      expect(screen.getByTestId('lights-status')).toHaveTextContent('Not reachable')
    )
    // The same element: it was not loaded again.
    expect(frame()).toBe(before)
  })

  it('saves a typed address and connects to it', async () => {
    saved = { address: '', height: 420 }
    const user = userEvent.setup()
    render(<LightsScreen />)
    await waitFor(() => expect(message()).toHaveTextContent('Enter the address'))
    await user.type(screen.getByTestId('lights-address'), '192.168.77.20')
    await user.click(screen.getByTestId('lights-connect'))
    expect(api.setLightsSettings).toHaveBeenCalledWith({ address: '192.168.77.20' })
    await waitFor(() => expect(frame()).toHaveAttribute('src', 'http://192.168.77.20/'))
  })

  it('refuses what is not an address, and saves nothing', async () => {
    const user = userEvent.setup()
    render(<LightsScreen />)
    await waitFor(() => expect(frame()).not.toBeNull())
    const field = screen.getByTestId('lights-address')
    await user.clear(field)
    await user.type(field, 'wled.local')
    await user.click(screen.getByTestId('lights-connect'))
    expect(api.setLightsSettings).not.toHaveBeenCalled()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('An address in numbers')
    // Still on the address that works.
    expect(frame()).toHaveAttribute('src', `http://${ADDRESS}/`)
  })

  it('forgets the address when the field is emptied', async () => {
    const user = userEvent.setup()
    render(<LightsScreen />)
    await waitFor(() => expect(frame()).not.toBeNull())
    await user.clear(screen.getByTestId('lights-address'))
    await user.click(screen.getByTestId('lights-connect'))
    await waitFor(() => expect(message()).toHaveTextContent('Enter the address'))
    expect(frame()).toBeNull()
  })

  it('loads the page again on request', async () => {
    const user = userEvent.setup()
    render(<LightsScreen />)
    await waitFor(() => expect(frame()).not.toBeNull())
    const before = frame()
    await user.click(screen.getByTestId('lights-reload'))
    expect(frame()).not.toBe(before)
    expect(frame()).toHaveAttribute('src', `http://${ADDRESS}/`)
  })

  it('stops asking once it is no longer shown', async () => {
    const { unmount } = render(<LightsScreen pollMs={20} />)
    await waitFor(() => expect(api.getLightsStatus.mock.calls.length).toBeGreaterThan(1))
    unmount()
    const asked = api.getLightsStatus.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(api.getLightsStatus.mock.calls.length).toBe(asked)
  })
})
