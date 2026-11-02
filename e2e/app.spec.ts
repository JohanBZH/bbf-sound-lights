import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { padIdsForDeckMode } from '../src/shared/types/deckMode'
import { extraPadIdsForDeck } from '../src/shared/types/padId'

let app: ElectronApplication
let page: Page
const captured: string[] = []

test.beforeAll(async () => {
  app = await electron.launch({ args: ['.'] })

  app.on('window', (win) => {
    win.on('console', (msg) => captured.push(`[console:${msg.type()}] ${msg.text()}`))
    win.on('pageerror', (err) => captured.push(`[pageerror] ${err.message}\n${err.stack ?? ''}`))
    win.on('requestfailed', (req) =>
      captured.push(`[requestfailed] ${req.url()} - ${req.failure()?.errorText}`)
    )
  })

  page = await app.firstWindow()
  page.on('console', (msg) => captured.push(`[console:${msg.type()}] ${msg.text()}`))
  page.on('pageerror', (err) => captured.push(`[pageerror] ${err.message}\n${err.stack ?? ''}`))
  page.on('requestfailed', (req) =>
    captured.push(`[requestfailed] ${req.url()} - ${req.failure()?.errorText}`)
  )
  await page.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(500)
})

test.afterAll(async () => {
  console.log('\n========== CAPTURED RENDERER DIAGNOSTICS ==========')
  console.log(captured.length > 0 ? captured.join('\n---\n') : '(nothing captured)')
  console.log('=====================================================\n')
  await app.close()
})

test('opens exactly one window', async () => {
  expect(app.windows().length).toBe(1)
})

test('renderer bundle actually mounts into #root (catches file:// root-relative asset 404s)', async () => {
  const rootHasChildren = await page.evaluate(
    () => (document.getElementById('root')?.childElementCount ?? 0) > 0
  )

  expect(rootHasChildren).toBe(true)
})

test('renderer has no direct Node access (contextIsolation/sandbox)', async () => {
  const hasRequire = await page.evaluate(
    () => typeof (window as unknown as { require?: unknown }).require
  )
  const hasProcess = await page.evaluate(
    () => typeof (window as unknown as { process?: unknown }).process
  )

  expect(hasRequire).toBe('undefined')
  expect(hasProcess).toBe('undefined')
})

test('preload contextBridge exposed both electron and api globals', async () => {
  const hasElectron = await page.evaluate(
    () => typeof (window as unknown as { electron?: unknown }).electron
  )
  const hasApi = await page.evaluate(() => typeof (window as unknown as { api?: unknown }).api)

  expect(hasElectron).toBe('object')
  expect(hasApi).toBe('object')
})

test('contextBridge app:getVersion round trip resolves to a non-empty string', async () => {
  const version = await page.evaluate(() => window.api.getVersion())

  expect(typeof version).toBe('string')
  expect(version.length).toBeGreaterThan(0)
})

test('shows a well-formed connection status ("Deck on" or "Failed to connect deck")', async () => {
  // Whether this shows "Deck on" or "Failed to connect deck" legitimately depends on
  // whether a real Hercules DJControl Instinct happens to be plugged into the machine
  // running this test -- CI never has one attached, but a developer's local machine might.
  // Confirmed 2026-07-03: real hardware connects and is correctly named end-to-end, including
  // through this exact Playwright-launched production build.
  // Icon only since Epic 5 (FR27): the text lives in the tooltip/accessible name.
  await expect(page.getByTestId('connection-status')).toHaveAttribute(
    'title',
    /^(Deck on|Failed to connect deck)$/
  )
})

test('no page errors after MIDI wiring settles (with or without real hardware attached)', async () => {
  // If a real controller is attached and sending MIDI messages, this window covers
  // ControllerProfile's onmidimessage handler actually running against live data.
  await page.waitForTimeout(1000)

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('renders the active-mode 4 pads per deck plus the 6 always-visible extra pads, not all 32 mode-gated pads', async () => {
  const padCount = await page.locator('[data-testid^="pad-"]').count()
  const defaultVisibleCount =
    padIdsForDeckMode(1, 'sampler').length +
    padIdsForDeckMode(2, 'sampler').length +
    extraPadIdsForDeck(1).length +
    extraPadIdsForDeck(2).length
  expect(padCount).toBe(defaultVisibleCount)
})

test('clicking a deck mode tab switches which 4 pads are shown for that deck', async () => {
  await page.locator('[data-testid="deck-1-mode-tab-loop"]').click()

  const loopPadIds = padIdsForDeckMode(1, 'loop')
  await expect(page.locator(`[data-testid="pad-${loopPadIds[0]}"]`)).toBeVisible()

  // Switch back to sampler so later tests (which assume the default mode) aren't affected.
  await page.locator('[data-testid="deck-1-mode-tab-sampler"]').click()
})

test('SampleLibrary loads the real (empty, on a fresh profile) imported-files list without page errors', async () => {
  // Exercises the real main-process JSON-file round trip (library:getImportedFiles), not a mock.
  await expect(page.locator('.sample-library')).toBeVisible()

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('PlaylistLibrary and both PlaylistPanel queues render without page errors', async () => {
  // Exercises the real main-process JSON-file round trip (library:listPlaylists), not a mock.
  await expect(page.locator('.playlist-library')).toBeVisible()
  await expect(page.locator('[data-testid="queue-drop-zone"]')).toHaveCount(2)

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('each PlaylistPanel shows a single centered Play button and a disabled seek bar when nothing is queued', async () => {
  const playButtons = page.getByRole('button', { name: /^play$/i })
  await expect(playButtons).toHaveCount(2)

  const seekBars = page.getByRole('slider', { name: /seek/i })
  await expect(seekBars).toHaveCount(2)
  await expect(seekBars.first()).toBeDisabled()

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('Import button opens the OS file dialog and adds the selected file to the library', async () => {
  // Playwright can't drive the native OS file picker, so we stub dialog.showOpenDialog in the
  // main process for this one interaction -- everything downstream (the real IPC round trip
  // through addImportedFiles' JSON persistence) still runs for real.
  await app.evaluate(async ({ dialog }, filePath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [filePath]
    })) as typeof dialog.showOpenDialog
  }, __filename)

  await page.getByRole('button', { name: /import/i }).click()

  await expect(page.getByText('app.spec.ts')).toBeVisible()

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('dragging the on-screen channel 1 Fader updates the store via the same setChannelVolume action as hardware', async () => {
  await page.getByRole('slider', { name: /channel 1 volume/i }).fill('0.2')

  await expect(page.getByRole('slider', { name: /channel 1 volume/i })).toHaveValue('0.2')

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('turning the on-screen channel 2 High EQKnob updates the store via the same setEq action as hardware', async () => {
  await page.getByRole('slider', { name: /channel 2 high eq/i }).fill('0.1')

  await expect(page.getByRole('slider', { name: /channel 2 high eq/i })).toHaveValue('0.1')

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('saving a preset under a fresh name writes it for real, listable via getImportedFiles-style IPC round trip', async () => {
  const presetName = `e2e-test-preset-${Date.now()}`

  await page.getByRole('textbox', { name: /preset name/i }).fill(presetName)
  await page.getByRole('button', { name: /save preset/i }).click()

  await expect
    .poll(() =>
      page.evaluate(
        (name) => window.api.listPresets().then((names) => names.includes(name)),
        presetName
      )
    )
    .toBe(true)

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('loading the just-saved preset via the real UI/IPC round trip does not crash the app', async () => {
  const row = page.locator('[data-testid^="preset-row-"]').first()
  await expect(row).toBeAttached()
  await row.click()

  await page.getByRole('button', { name: /^load preset$/i }).click()
  await page.waitForTimeout(300)

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('deleting a preset via the real UI/IPC round trip removes it from the list', async () => {
  const presetName = `e2e-test-preset-delete-me-${Date.now()}`
  await page.getByRole('textbox', { name: /preset name/i }).fill(presetName)
  await page.getByRole('button', { name: /save preset/i }).click()

  const row = page.getByTestId(`preset-row-${presetName}`)
  await expect(row).toBeAttached()
  await row.click()

  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: /delete preset/i }).click()

  await expect(row).not.toBeAttached()

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('dragging the on-screen Crossfader updates the store via the same setCrossfader action as hardware', async () => {
  await page.getByRole('slider', { name: /crossfader/i }).fill('0.75')

  await expect(page.getByRole('slider', { name: /crossfader/i })).toHaveValue('0.75')

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('selecting a pad shows its config panel with channel, mode and gain trim, without page errors', async () => {
  await page.locator('[data-testid="pad-deck2-sampler-1"]').click()

  await expect(page.locator('.pad-config-panel')).toContainText('Channel 2')
  await expect(page.getByRole('radio', { name: /loop/i })).toBeVisible()
  await page.getByRole('radio', { name: /loop/i }).click()
  await expect(page.getByRole('radio', { name: /loop/i })).toBeChecked()
  await page.getByRole('slider', { name: /gain trim/i }).fill('0.5')

  const pageErrors = captured.filter((entry) => entry.startsWith('[pageerror]'))
  expect(pageErrors).toEqual([])
})

test('soundcheck: the native meter runs and a take round-trips through IPC', async () => {
  // Needs at least one real input device (true on the dev machine, the only place this runs,
  // AD-8 amendment). The meter takes ~2 s to open a PulseAudio stream plus 2 s to fill its
  // first window, hence the generous timeout.
  await expect(page.getByTestId('live-level-score')).toHaveText(/^\d+$/, { timeout: 10_000 })

  // A take stopped before 2 s exercises start/stop end to end without writing a vote file
  // into the real userData (the e2e run shares it with the developer's own app).
  await page.getByRole('tab', { name: 'Vote' }).click()
  await page.getByRole('button', { name: /new vote/i }).click()
  await page.getByTestId('vote-start').click()
  await expect(page.getByTestId('live-level-take')).toHaveText('T1', { timeout: 2000 })
  await page.getByTestId('vote-stop').click()
  await expect(page.getByTestId('vote-notice')).toContainText(/too short/i)
})

test('soundcheck: Chromium labels the meter device the same way (mic-to-channel-B matching)', async () => {
  const status = await page.evaluate(() => window.api.getMeterStatus())
  const meterName = status?.activeDevice?.name
  expect(meterName).toBeTruthy()

  // Labels are hidden until a capture has been allowed once: open and close a stream first.
  const labels = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    stream.getTracks().forEach((track) => track.stop())
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices.filter((d) => d.kind === 'audioinput').map((d) => d.label)
  })
  expect(labels).toContain(meterName)
})
