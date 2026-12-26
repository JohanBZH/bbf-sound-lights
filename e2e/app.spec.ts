import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { INITIAL_DECK_MODE, padIdsForDeckMode } from '../src/shared/types/deckMode'
import { extraPadIdsForDeck } from '../src/shared/types/padId'

// These tests run the built app for real: real main process, real IPC, real files.
//
// BBF_USER_DATA_DIR points the app at a fresh temporary folder, so a run never reads or
// writes the presets, playlists and votes of the person running it, and always starts from an
// empty profile. The suite refuses to run if the app ignores it.
//
// They need a display: the app window opens for the length of the run. Chromium's headless
// platform (--ozone-platform=headless) is not an option, Electron 39.8 crashes with it as soon
// as a window is created (checked with an empty app, so not something this project does).
// The two "soundcheck" tests at the end also need a real audio input device.

// One app instance serves the whole file and the tests build on each other (a preset saved by
// one is loaded by the next). Serial mode states that: after a failure the rest is skipped.
// The default would instead close the app and launch a new one, on a new empty profile, for
// every test that fails: a window opening again and again, and later tests failing only
// because what they build on is gone.
test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let page: Page
let userDataDir: string
const captured: string[] = []

const pageErrors = (): string[] => captured.filter((entry) => entry.startsWith('[pageerror]'))

test.beforeAll(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'bbf-e2e-'))
  app = await electron.launch({
    args: ['.'],
    env: { ...(process.env as Record<string, string>), BBF_USER_DATA_DIR: userDataDir }
  })

  app.on('window', (win) => {
    win.on('console', (msg) => captured.push(`[console:${msg.type()}] ${msg.text()}`))
    win.on('pageerror', (err) => captured.push(`[pageerror] ${err.message}\n${err.stack ?? ''}`))
    win.on('requestfailed', (req) =>
      captured.push(`[requestfailed] ${req.url()} - ${req.failure()?.errorText}`)
    )
  })

  // Everything below writes presets and playlists. If the override ever stops working, stop
  // here instead of letting the suite write into the real profile.
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  if (userData !== userDataDir) {
    await app.close()
    throw new Error(`The app is using ${userData} instead of the temporary folder ${userDataDir}`)
  }

  page = await app.firstWindow()
  page.on('console', (msg) => captured.push(`[console:${msg.type()}] ${msg.text()}`))
  page.on('pageerror', (err) => captured.push(`[pageerror] ${err.message}\n${err.stack ?? ''}`))
  page.on('requestfailed', (req) =>
    captured.push(`[requestfailed] ${req.url()} - ${req.failure()?.errorText}`)
  )
  await page.waitForLoadState('domcontentloaded')

  // The meter prefers a USB microphone and falls back to the internal one, with a modal
  // "Microphone fallback" pop-up. That is the intended behaviour on a machine without the USB
  // microphone, and a modal blocks every click behind it, at whatever moment the meter gets
  // there. Acknowledge it whenever it shows up, like the operator would.
  const fallbackWarning = page.getByRole('alertdialog', { name: 'Microphone fallback' })
  await page.addLocatorHandler(fallbackWarning, async () => {
    await fallbackWarning.getByRole('button', { name: 'OK' }).click()
  })

  await page.waitForTimeout(500)
})

test.afterAll(async () => {
  console.log('\n========== CAPTURED RENDERER DIAGNOSTICS ==========')
  console.log(captured.length > 0 ? captured.join('\n---\n') : '(nothing captured)')
  console.log('=====================================================\n')
  await app.close()
  await rm(userDataDir, { recursive: true, force: true })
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
  // running this test.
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

  expect(pageErrors()).toEqual([])
})

test('renders the 4 pads of the bank each deck is locked to, plus the 6 extra pads', async () => {
  // Exactly "pad-<id>": each pad also carries test ids for its own controls (pad-<id>-mode-...).
  const padIds = [
    ...padIdsForDeckMode(1, INITIAL_DECK_MODE),
    ...padIdsForDeckMode(2, INITIAL_DECK_MODE),
    ...extraPadIdsForDeck(1),
    ...extraPadIdsForDeck(2)
  ]
  for (const padId of padIds) {
    await expect(page.getByTestId(`pad-${padId}`)).toBeVisible()
  }

  // A pad of a bank the screen does not show is not rendered.
  const hiddenPadId = padIdsForDeckMode(1, 'sampler')[0]
  await expect(page.getByTestId(`pad-${hiddenPadId}`)).toHaveCount(0)
})

test('a pad switches playback mode from its own buttons', async () => {
  const padId = padIdsForDeckMode(2, INITIAL_DECK_MODE)[0]

  await page.getByTestId(`pad-${padId}-mode-loop`).click()

  await expect(page.getByTestId(`pad-${padId}-mode-loop`)).toHaveAttribute('aria-pressed', 'true')
  expect(pageErrors()).toEqual([])
})

test('PlaylistLibrary and both PlaylistPanel queues render without page errors', async () => {
  // Exercises the real main-process round trip (playlist:list), not a mock.
  await expect(page.locator('.playlist-library')).toBeVisible()
  await expect(page.locator('[data-testid="queue-drop-zone"]')).toHaveCount(2)
  await expect(page.getByText('No saved playlists yet')).toBeVisible()

  expect(pageErrors()).toEqual([])
})

test('each PlaylistPanel shows a single centered Play button and a disabled seek bar when nothing is queued', async () => {
  const playButtons = page.getByRole('button', { name: /^play$/i })
  await expect(playButtons).toHaveCount(2)

  const seekBars = page.getByRole('slider', { name: /seek/i })
  await expect(seekBars).toHaveCount(2)
  await expect(seekBars.first()).toBeDisabled()

  expect(pageErrors()).toEqual([])
})

// The fader, knobs and crossfader are custom widgets (role="slider"), not <input type="range">:
// there is nothing to type a value into. They are driven here the way a keyboard user would:
// arrows move by 0.01, Shift+arrows by 0.1. The value read back is the store's.
const sliderValue = (name: RegExp): Promise<number> =>
  page
    .getByRole('slider', { name })
    .getAttribute('aria-valuenow')
    .then((value) => Number(value))

async function nudge(name: RegExp, key: string, times: number): Promise<void> {
  const slider = page.getByRole('slider', { name })
  for (let i = 0; i < times; i++) {
    await slider.press(key)
  }
}

test('the on-screen channel 1 fader moves the store value, like the hardware fader does', async () => {
  expect(await sliderValue(/channel 1 volume/i)).toBe(1)

  await nudge(/channel 1 volume/i, 'Shift+ArrowDown', 2)

  await expect.poll(() => sliderValue(/channel 1 volume/i)).toBeCloseTo(0.8, 5)
  expect(pageErrors()).toEqual([])
})

test('the on-screen channel 2 High EQ knob moves the store value, like the hardware knob does', async () => {
  expect(await sliderValue(/channel 2 high eq/i)).toBe(0.5)

  await nudge(/channel 2 high eq/i, 'Shift+ArrowUp', 1)

  await expect.poll(() => sliderValue(/channel 2 high eq/i)).toBeCloseTo(0.6, 5)
  expect(pageErrors()).toEqual([])
})

test('the on-screen crossfader moves the store value, like the hardware crossfader does', async () => {
  expect(await sliderValue(/crossfader/i)).toBe(0.5)

  await nudge(/crossfader/i, 'Shift+ArrowRight', 2)

  await expect.poll(() => sliderValue(/crossfader/i)).toBeCloseTo(0.7, 5)
  expect(pageErrors()).toEqual([])
})

// --- Presets: the real UI, IPC and files -------------------------------------------------------

const PRESET = 'e2e preset'

test('saving a preset writes it for real, complete and listed', async () => {
  await page.getByRole('button', { name: /save preset/i }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(PRESET)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()

  await expect.poll(() => page.evaluate(() => window.api.listPresets())).toContain(PRESET)
  // The mixer moves made above went into the file.
  const preset = await page.evaluate((name) => window.api.readPreset(name), PRESET)
  expect(preset?.mixer.crossfader).toBeCloseTo(0.7, 5)
  expect(preset?.mixer.channel1.volume).toBeCloseTo(0.8, 5)

  expect(pageErrors()).toEqual([])
})

test('a name that cannot be a file name is refused by the dialog and by the main process', async () => {
  await page.getByRole('button', { name: /save preset/i }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('AC/DC night')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/cannot contain/i)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /cancel/i })
    .click()

  // The main process does not rely on the dialog having checked: called directly, it refuses
  // too, and nothing is written outside the presets folder.
  const refusal = await page.evaluate(async () => {
    const preset = await window.api.readPreset('e2e preset')
    return window.api.writePreset('../escaped', preset!).then(
      () => 'written',
      (error: Error) => error.message
    )
  })
  expect(refusal).toMatch(/cannot contain/i)
  expect(await page.evaluate(() => window.api.listPresets())).toEqual([PRESET])
})

test('loading the saved preset restores the mixer through the real UI and IPC', async () => {
  await nudge(/crossfader/i, 'Shift+ArrowLeft', 3)
  await expect.poll(() => sliderValue(/crossfader/i)).toBeCloseTo(0.4, 5)

  // Scoped: the search field of the playlist library is a combobox too.
  await page.getByTestId('preset-manager').getByRole('combobox').click()
  await page.getByRole('option', { name: PRESET, exact: true }).click()
  await page.getByRole('button', { name: /^load preset$/i }).click()

  await expect.poll(() => sliderValue(/crossfader/i)).toBeCloseTo(0.7, 5)
  expect(pageErrors()).toEqual([])
})

test('renaming then deleting a preset goes through the real files', async () => {
  await page.getByRole('button', { name: /rename preset/i }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('e2e preset renamed')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^rename$/i })
    .click()
  await expect
    .poll(() => page.evaluate(() => window.api.listPresets()))
    .toEqual(['e2e preset renamed'])

  await page.getByRole('button', { name: /delete preset/i }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^delete$/i })
    .click()
  await expect.poll(() => page.evaluate(() => window.api.listPresets())).toEqual([])

  expect(pageErrors()).toEqual([])
})

// --- Playlists: what is saved automatically and what is not --------------------------------------

const PLAYLIST = 'e2e playlist'
const savedTracks = (name: string): Promise<{ filePath: string; note?: string }[] | undefined> =>
  page
    .evaluate((playlistName) => window.api.readPlaylist(playlistName), name)
    .then((playlist) => playlist?.tracks.map(({ filePath, note }) => ({ filePath, note })))

test('a queue built by hand is saved as a playlist, and the deck is bound to it', async () => {
  // Playwright cannot drive the native file picker, so dialog.showOpenDialog is stubbed in the
  // main process. Everything after it is real. Two existing files stand in for audio files:
  // they are listed and saved, never played.
  const files = [__filename, join(__dirname, '..', 'package.json')]
  await app.evaluate(async ({ dialog }, filePaths) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths
    })) as typeof dialog.showOpenDialog
  }, files)

  const deckA = page.getByTestId('queue-drop-zone').first()
  await deckA.getByRole('button', { name: /add track/i }).click()
  await expect(deckA.getByTestId('queue-track-row-1')).toBeVisible()

  await deckA.getByRole('button', { name: /^save$/i }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(PLAYLIST)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()

  await expect(deckA.getByTestId('queue-bound-playlist')).toHaveText(PLAYLIST)
  await expect(page.getByTestId(`playlist-row-${PLAYLIST}`)).toBeVisible()
  expect(await savedTracks(PLAYLIST)).toEqual(files.map((filePath) => ({ filePath })))
  // Every saved entry has an id: that is what a note is addressed to.
  const ids = await page.evaluate(
    (name) => window.api.readPlaylist(name).then((playlist) => playlist!.tracks.map((t) => t.id)),
    PLAYLIST
  )
  expect(new Set(ids).size).toBe(2)
  expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true)
})

test('a note typed on a track of a bound queue reaches the saved playlist by itself', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  await deckA.getByTestId('queue-track-row-0').click()

  const notes = page.getByRole('textbox', { name: /track notes/i })
  await notes.fill('play after the speech')

  // No blur, no Save: the note is written a moment after the last keystroke.
  await expect
    .poll(() => savedTracks(PLAYLIST).then((tracks) => tracks?.[0].note))
    .toBe('play after the speech')
})

test('a track moved by hand changes the deck only: the saved playlist keeps its order', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const packageJson = join(__dirname, '..', 'package.json')

  // Row 0 dragged onto row 1. The gesture itself is the browser's; the two events it ends in
  // are sent here with one real DataTransfer, so what the drop reads is what the row's own
  // dragstart wrote.
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer())
  await deckA.getByTestId('queue-track-row-0').dispatchEvent('dragstart', { dataTransfer })
  await deckA.getByTestId('queue-track-row-1').dispatchEvent('drop', { dataTransfer })

  await expect(deckA.getByTestId('queue-track-row-0')).toContainText('package')
  await expect(deckA.getByTestId('queue-bound-playlist')).toHaveText(
    `${PLAYLIST} · unsaved changes`
  )

  // Give a wrong implementation the time to write the move.
  await page.waitForTimeout(1500)
  expect(await savedTracks(PLAYLIST)).toEqual([
    { filePath: __filename, note: 'play after the speech' },
    { filePath: packageJson }
  ])
})

test('the sort button leads back to the saved order, and only Save writes a sort', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const packageJson = join(__dirname, '..', 'package.json')
  const bound = deckA.getByTestId('queue-bound-playlist')
  const savedOrder = (): Promise<string[]> =>
    savedTracks(PLAYLIST).then((tracks) => tracks!.map((track) => track.filePath))

  // The deck holds "package" then "app.spec" (moved by hand above): descending, and not the
  // saved order. The step on offer is the way back.
  await deckA.getByRole('button', { name: 'Back to the saved order' }).click()
  await expect(deckA.getByTestId('queue-track-row-0')).toContainText('app.spec')
  await expect(bound).toHaveText(PLAYLIST)

  // The saved order is ascending as it is, so the next step is descending.
  await deckA.getByRole('button', { name: 'Sort by name descending' }).click()
  await expect(deckA.getByTestId('queue-track-row-0')).toContainText('package')
  await expect(bound).toHaveText(`${PLAYLIST} · unsaved changes`)

  // Give a wrong implementation the time to write the sort.
  await page.waitForTimeout(1500)
  expect(await savedOrder()).toEqual([__filename, packageJson])

  // Save, keeping the name, is what writes the order on screen.
  await deckA.getByRole('button', { name: /^save$/i }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()
  await expect.poll(savedOrder).toEqual([packageJson, __filename])
  await expect(bound).toHaveText(PLAYLIST)
  // The order on screen is the saved one now: there is nothing left to go back to.
  await expect(deckA.getByRole('button', { name: 'Sort by name ascending' })).toBeVisible()
})

test('removing a track does not change the saved playlist until Save keeps the name', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()

  await deckA.getByTestId('queue-track-row-1-remove').click()
  await expect(deckA.getByTestId('queue-bound-playlist')).toContainText(/unsaved changes/i)
  // Give a wrong implementation the time to write the removal.
  await page.waitForTimeout(1500)
  expect(await savedTracks(PLAYLIST)).toHaveLength(2)

  // Save opens on the current name; keeping it replaces the playlist with the queue.
  await deckA.getByRole('button', { name: /^save$/i }).click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue(PLAYLIST)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()

  await expect.poll(() => savedTracks(PLAYLIST).then((tracks) => tracks?.length)).toBe(1)
  await expect(deckA.getByTestId('queue-bound-playlist')).not.toContainText(/unsaved/i)
})

test('Save under another name creates a second playlist and leaves the first one alone', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const original = await savedTracks(PLAYLIST)

  await deckA.getByRole('button', { name: /^save$/i }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('e2e playlist copy')
  await expect(page.getByTestId('save-name-hint')).toContainText(`"${PLAYLIST}" stays as it is`)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^save$/i })
    .click()

  await expect
    .poll(() => page.evaluate(() => window.api.listPlaylists()))
    .toEqual([PLAYLIST, 'e2e playlist copy'])
  expect(await savedTracks(PLAYLIST)).toEqual(original)
  await expect(deckA.getByTestId('queue-bound-playlist')).toHaveText('e2e playlist copy')
})

test('a playlist deleted while loaded in a deck does not come back', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()

  await page.getByTestId('playlist-row-e2e playlist copy-delete').click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^delete$/i })
    .click()
  await expect.poll(() => page.evaluate(() => window.api.listPlaylists())).toEqual([PLAYLIST])

  // The deck keeps its track but is no longer bound; a note typed now must not re-create it.
  await expect(deckA.getByTestId('queue-bound-playlist')).toHaveCount(0)
  await deckA.getByTestId('queue-track-row-0').click()
  await page.getByRole('textbox', { name: /track notes/i }).fill('typed after the delete')
  await page.waitForTimeout(1500)

  expect(await page.evaluate(() => window.api.listPlaylists())).toEqual([PLAYLIST])
  expect(pageErrors()).toEqual([])
})

test('a file that does not exist is flagged in the list and reported when played', async () => {
  await page.evaluate(() =>
    window.api.writePlaylist('e2e missing', { tracks: [{ filePath: '/nonexistent/ghost.mp3' }] })
  )
  // Deleting a playlist makes the library list refresh; reuse that to see the new one.
  await page.getByTestId(`playlist-row-${PLAYLIST}-delete`).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^delete$/i })
    .click()

  await page.getByTestId('playlist-row-e2e missing').click()
  await page.getByRole('button', { name: /load into deck b/i }).click()
  const deckB = page.getByTestId('queue-drop-zone').nth(1)
  await expect(deckB.getByTestId('queue-track-row-0-error')).toBeVisible()
  const warning = page.getByTestId('notice-warning')
  await expect(warning).toContainText('1 track of "e2e missing"')
  await warning.getByRole('button', { name: 'Dismiss' }).click()
  await expect(warning).toHaveCount(0)

  await deckB.getByTestId('queue-track-row-0').dblclick()

  const error = page.getByTestId('notice-error')
  await expect(error).toContainText('Deck B: cannot play "ghost" (file not found).')
  // The deck does not stay stuck on "playing" with nothing loaded.
  await expect(deckB.getByRole('button', { name: /^play$/i })).toBeVisible()
  // An error stays until dismissed.
  await error.getByRole('button', { name: 'Dismiss' }).click()
  await expect(error).toHaveCount(0)
  expect(pageErrors()).toEqual([])
})

// --- Soundcheck: needs a real audio input device -------------------------------------------------

test('soundcheck: the native meter runs and a take round-trips through IPC', async () => {
  // Needs at least one real input device (true on the dev machine, the only place this runs,
  // AD-8 amendment). The meter takes ~2 s to open a PulseAudio stream plus 2 s to fill its
  // first window, hence the generous timeout.
  await expect(page.getByTestId('live-level-score')).toHaveText(/^\d+$/, { timeout: 10_000 })

  // A take stopped before 2 s exercises start/stop end to end without writing a vote file.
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
