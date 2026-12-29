import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Locator, Page } from 'playwright'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { crc32, deflateSync } from 'zlib'
import { tmpdir } from 'os'
import { join } from 'path'
import { INITIAL_DECK_MODE, padIdsForDeckMode } from '../src/shared/types/deckMode'
import { mediaUrlForPath } from '../src/shared/mediaUrl'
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

// Some things a test cannot judge by itself: what a drop target looks like while something
// hovers it, for one. Run with BBF_E2E_SHOTS set to a folder and a screenshot of each such
// state is kept there, to be looked at. Without it nothing is written.
const shotsDir = process.env.BBF_E2E_SHOTS
const shot = async (name: string, of: Page = page): Promise<void> => {
  if (!shotsDir) return
  await mkdir(shotsDir, { recursive: true })
  await of.screenshot({ path: join(shotsDir, `${name}.png`) })
}

// Drag and drop is driven by its events, not by moving a real pointer: what is under test is
// what the app does with a drag, and the gesture itself is the browser's. One real
// DataTransfer is carried from dragstart to drop, so what a target reads is what the app's own
// dragstart wrote.
const newDrag = (): ReturnType<Page['evaluateHandle']> =>
  page.evaluateHandle(() => new DataTransfer())

/** Where the pointer is when it is in the top or the bottom half of an element. */
const pointerOver = async (
  target: Locator,
  half: 'top' | 'bottom'
): Promise<{ clientX: number; clientY: number }> => {
  const box = (await target.boundingBox())!
  return {
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height * (half === 'top' ? 0.25 : 0.75)
  }
}

/** A short, valid, silent WAV file: 16-bit mono PCM. */
function silentWav(seconds: number): Buffer {
  const sampleRate = 8000
  const data = Buffer.alloc(Math.round(sampleRate * seconds) * 2)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16) // size of the format block
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // one channel
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28) // bytes per second
  header.writeUInt16LE(2, 32) // bytes per frame
  header.writeUInt16LE(16, 34) // bits per sample
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

/** A valid PNG picture: a warm gradient, so that a screenshot shows where it is drawn. */
function gradientPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const typed = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const check = Buffer.alloc(4)
    check.writeUInt32BE(crc32(typed))
    return Buffer.concat([length, typed, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per channel
  header[9] = 2 // red, green, blue
  // Each row: one byte that says "not filtered", then its pixels.
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * (width * 3 + 1) + 1 + x * 3
      rows[at] = Math.round(60 + (150 * x) / width)
      rows[at + 1] = Math.round(30 + (70 * y) / height)
      rows[at + 2] = 24
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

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

test('a played mark ticked by hand on Playlist A reaches the saved playlist by itself', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const deckB = page.getByTestId('queue-drop-zone').nth(1)
  const savedMarks = (): Promise<boolean[] | undefined> =>
    page
      .evaluate((name) => window.api.readPlaylist(name), PLAYLIST)
      .then((playlist) => playlist?.tracks.map((track) => track.played === true))

  // Only Playlist A follows the show: Playlist B has no box.
  await expect(deckA.getByRole('checkbox')).toHaveCount(2)
  await expect(deckB.getByRole('checkbox')).toHaveCount(0)

  // No Save: the tick is written at once, and the row is greyed.
  const box = deckA.getByTestId('queue-track-row-1-played')
  await box.check()
  await expect(deckA.getByTestId('queue-track-row-1')).toHaveAttribute('data-played', 'true')
  await expect.poll(savedMarks).toEqual([false, true])
  // Ticking is not selecting: the notes still belong to the track focused before.
  await expect(deckA.getByTestId('queue-track-row-0')).toHaveAttribute('data-focused', 'true')
  await expect(deckA.getByTestId('queue-bound-playlist')).not.toContainText('unsaved changes')
  await shot('playlist-played-mark')

  // A new show: every mark goes at once, after a confirmation, and the note stays.
  await deckA.getByRole('button', { name: 'Clear all played marks' }).click()
  await page.getByRole('button', { name: 'Clear marks' }).click()
  await expect(box).not.toBeChecked()
  await expect.poll(savedMarks).toEqual([false, false])
  expect((await savedTracks(PLAYLIST))?.[0].note).toBe('play after the speech')
})

test('a track moved by hand changes the deck only: the saved playlist keeps its order', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const packageJson = join(__dirname, '..', 'package.json')

  // Row 0 dragged onto the bottom half of row 1: it lands below it.
  const target = deckA.getByTestId('queue-track-row-1')
  const dataTransfer = await newDrag()
  await deckA.getByTestId('queue-track-row-0').dispatchEvent('dragstart', { dataTransfer })
  await target.dispatchEvent('drop', { dataTransfer, ...(await pointerOver(target, 'bottom')) })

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

// --- Dragging tracks: onto the other deck, onto a pad ----------------------------------------------

test('a track dragged from deck A onto deck B is copied there, where it is dropped, with its note', async () => {
  const deckA = page.getByTestId('queue-drop-zone').first()
  const deckB = page.getByTestId('queue-drop-zone').nth(1)
  const notes = page.getByRole('textbox', { name: /track notes/i })
  const rows = (deck: Locator): Locator => deck.getByTestId(/^queue-track-row-\d+$/)

  // Deck A holds one track, with the note typed in the test above. Deck B is empty.
  await expect(rows(deckA)).toHaveCount(1)
  await expect(rows(deckB)).toHaveCount(0)

  const dataTransfer = await newDrag()
  await rows(deckA).first().dispatchEvent('dragstart', { dataTransfer })

  // While it hovers, deck B says it would take it.
  await deckB.dispatchEvent('dragover', { dataTransfer })
  await expect(deckB).toHaveAttribute('data-drop-target', 'true')
  await shot('track-hovering-empty-deck')
  await deckB.dispatchEvent('drop', { dataTransfer })

  await expect(deckB).toHaveAttribute('data-drop-target', 'false')
  await expect(rows(deckB)).toHaveCount(1)
  await expect(rows(deckB).first()).toContainText('package')
  // A copy: deck A still has its track.
  await expect(rows(deckA)).toHaveCount(1)
  // The note came along, and from now on it is the copy's own.
  await rows(deckB).first().click()
  await expect(notes).toHaveValue('typed after the delete')
  await notes.fill('first copy')

  // A second copy, dropped on the top half of the row that is there: it lands above it.
  const target = rows(deckB).first()
  const above = await pointerOver(target, 'top')
  await target.dispatchEvent('dragover', { dataTransfer, ...above })
  await expect(target).toHaveAttribute('data-drop-line', 'above')
  await shot('track-hovering-a-row')
  await target.dispatchEvent('drop', { dataTransfer, ...above })

  await expect(rows(deckB)).toHaveCount(2)
  await rows(deckB).nth(0).click()
  await expect(notes).toHaveValue('typed after the delete')
  await rows(deckB).nth(1).click()
  await expect(notes).toHaveValue('first copy')
  await expect(rows(deckA)).toHaveCount(1)
  expect(pageErrors()).toEqual([])
})

test('a track dragged from a queue onto a pad becomes its sample', async () => {
  // A real audio file this time: a pad decodes what it is given.
  const tone = join(userDataDir, 'e2e tone.wav')
  await writeFile(tone, silentWav(0.2))
  await app.evaluate(
    async ({ dialog }, filePaths) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths
      })) as typeof dialog.showOpenDialog
    },
    [tone]
  )

  const deckA = page.getByTestId('queue-drop-zone').first()
  await deckA.getByRole('button', { name: /add track/i }).click()
  const row = deckA.getByTestId('queue-track-row-1')
  await expect(row).toContainText('e2e tone')

  const [firstPad, secondPad] = padIdsForDeckMode(1, INITIAL_DECK_MODE)
  const pad = page.getByTestId(`pad-${firstPad}`)
  const dataTransfer = await newDrag()
  await row.dispatchEvent('dragstart', { dataTransfer })
  await pad.dispatchEvent('dragover', { dataTransfer })
  await expect(pad).toHaveAttribute('data-drop-target', 'true')
  await shot('track-hovering-a-pad')
  await pad.dispatchEvent('drop', { dataTransfer })

  await expect(pad.locator('.pad-sample-name')).toHaveText('e2e tone')
  await expect(pad).toHaveAttribute('data-drop-target', 'false')
  // A copy here too: the queue keeps its track.
  await expect(row).toContainText('e2e tone')

  // Dragged text is not a file, whatever it says: a pad does not offer to take it.
  const text = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', '/music/looks-like-a-file.wav')
    return transfer
  })
  const otherPad = page.getByTestId(`pad-${secondPad}`)
  await otherPad.dispatchEvent('dragover', { dataTransfer: text })
  await expect(otherPad).toHaveAttribute('data-drop-target', 'false')
  await deckA.dispatchEvent('dragover', { dataTransfer: text })
  await expect(deckA).toHaveAttribute('data-drop-target', 'false')
  expect(pageErrors()).toEqual([])
})

// --- Playing a track: streamed from disk, not loaded ------------------------------------------------

test('a long track is streamed: it starts, seeks by byte range, ends, and its sound reaches the mixer', async () => {
  // Twenty minutes, 19 MB. Silent, so the test makes no sound; the path the bytes take is the
  // same as for music.
  const long = join(userDataDir, 'e2e twenty minutes.wav')
  await writeFile(long, silentWav(20 * 60))
  await app.evaluate(
    async ({ dialog }, filePaths) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths
      })) as typeof dialog.showOpenDialog
    },
    [long]
  )

  const deckA = page.getByTestId('queue-drop-zone').first()
  await deckA.getByRole('button', { name: /add track/i }).click()
  const row = deckA.getByTestId(/^queue-track-row-\d+$/).filter({ hasText: 'e2e twenty minutes' })
  await row.dblclick()

  // "1:07 / 20:00", read as the number of seconds played.
  const label = deckA.getByText(/^\d+:\d\d \/ \d+:\d\d$/)
  const position = async (): Promise<number> => {
    const [minutes, seconds] = ((await label.textContent()) ?? '').split(' / ')[0].split(':')
    return Number(minutes) * 60 + Number(seconds)
  }
  const silenced = (): string[] =>
    captured.filter((line) => /outputs zeroes due to CORS/.test(line))

  // It plays: the element got its file from the app's media scheme.
  await expect(label).toHaveText(/ \/ 20:00$/)
  await expect.poll(position).toBeGreaterThan(0)

  // A click in the middle of the seek bar. The bytes for minute 10 are 9 MB into the file:
  // the element asks for them with a Range request, and goes on playing from there.
  const seekBar = deckA.getByRole('slider', { name: 'Seek' })
  const box = (await seekBar.boundingBox())!
  await seekBar.click({ position: { x: box.width / 2, y: box.height / 2 } })
  await expect.poll(position).toBeGreaterThan(9 * 60)
  const landed = await position()
  expect(landed).toBeLessThan(11 * 60)
  await expect.poll(position).toBeGreaterThan(landed)

  // From the keyboard too: Page Up is a tenth of the track, two minutes here. Each key press
  // used to be undone at once by a second seek, back to where the track was.
  await seekBar.press('PageUp')
  await seekBar.press('PageUp')
  await expect.poll(position).toBeGreaterThan(13 * 60)
  expect(await position()).toBeLessThan(15 * 60)

  // Its sound is let into the mixer. When it is not, the track plays all the same and the
  // only sign is a line in the console.
  expect(silenced()).toEqual([])

  // The end of the file is the end of the track: last of the queue, the deck stops.
  await seekBar.press('End')
  await expect(deckA.getByRole('button', { name: /^play$/i })).toBeVisible()
  expect(pageErrors()).toEqual([])

  // The check on the console is only worth something if that line does appear when the sound
  // is blocked. Same file, same kind of graph, minus the CORS request the decks make:
  await page.evaluate(async (url) => {
    const context = new AudioContext()
    const audio = new Audio()
    context.createMediaElementSource(audio).connect(context.destination)
    audio.src = url
    await audio.play()
    await new Promise((resolve) => setTimeout(resolve, 300))
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    await context.close()
  }, mediaUrlForPath(long))
  await expect.poll(() => silenced().length).toBeGreaterThan(0)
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

// --- The audience screen's switch, in the header -------------------------------------------------

test('the header button opens the audience screen on the ambiance, with its text, and closes it', async () => {
  const toggle = page.getByTestId('audience-screen-toggle')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  // Nothing is in progress (no vote, no target attempt): the screen opens on the ambiance.
  const [display] = await Promise.all([app.waitForEvent('window'), toggle.click()])
  await display.waitForLoadState('domcontentloaded')
  const screen = display.getByTestId('vote-display')
  await expect(screen).toHaveAttribute('data-phase', 'ambient')
  // The main process told the operator window that the screen is there.
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  // A text typed in the Ambiance tab is a draft until it is validated.
  await page.getByRole('tab', { name: 'Ambiance' }).click()
  const field = page.getByTestId('ambient-text')
  await field.fill('Bienvenue à la taverne')
  await display.waitForTimeout(300)
  await expect(display.getByTestId('ambient-display-text')).toHaveCount(0)
  await field.press('Enter')
  const text = display.getByTestId('ambient-display-text')
  await expect(text).toHaveText('Bienvenue à la taverne')
  await expect
    .poll(() => page.evaluate(() => window.api.getAmbientSettings()))
    .toMatchObject({ text: 'Bienvenue à la taverne' })
  // The text fades in: a screenshot taken at once would show it half there.
  await display.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished)
    )
  )
  await shot('ambiance-texte', display)

  // Same lettering and same size as the main line of a vote, measured in the same window.
  const lettering = (testId: string): Promise<Record<string, string>> =>
    display.getByTestId(testId).evaluate((element) => {
      const style = getComputedStyle(element)
      return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight }
    })
  const ambientLettering = await lettering('ambient-display-text')
  await page.evaluate(() => window.api.updateVoteDisplay({ phase: 'ready', labels: ['A', 'B'] }))
  await expect(screen).toHaveAttribute('data-phase', 'ready')
  expect(await lettering('vote-display-title')).toEqual(ambientLettering)

  // Removing the text brings the ambiance back on screen, without it.
  await page.getByTestId('ambient-text-clear').click()
  await expect(screen).toHaveAttribute('data-phase', 'ambient')
  await expect(display.getByTestId('ambient-display-text')).toHaveCount(0)
  await expect(field).toHaveValue('')

  // The same button closes the screen.
  await Promise.all([display.waitForEvent('close'), toggle.click()])
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(app.windows()).toHaveLength(1)

  // Closed from the audience window itself (Escape): the button follows.
  const [again] = await Promise.all([app.waitForEvent('window'), toggle.click()])
  await again.waitForLoadState('domcontentloaded')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await again.getByTestId('vote-display').waitFor()
  await Promise.all([
    again.waitForEvent('close'),
    // The window goes on the key going down: the key coming up has no window left to reach,
    // which Playwright reports as an error of the key press. The closing is what is checked.
    again.keyboard.press('Escape').catch(() => {})
  ])
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(pageErrors()).toEqual([])
})

// --- Soundcheck: needs a real audio input device -------------------------------------------------

test('soundcheck: the native meter runs and a take round-trips through IPC', async () => {
  // Needs at least one real input device (true on the dev machine, the only place this runs,
  // AD-8 amendment). The meter takes ~2 s to open a PulseAudio stream plus 2 s to fill its
  // first window, hence the generous timeout.
  await expect(page.getByTestId('live-level-score')).toHaveText(/^\d+$/, { timeout: 10_000 })

  // A take stopped before 2 s exercises start/stop end to end without writing a vote file.
  await page.getByRole('tab', { name: 'Applaudimètre' }).click()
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

// --- The audience screen: a second window, in French, about a choice -----------------------------

test('the audience screen announces, listens, and names the choice or says it is shared', async () => {
  await page.getByRole('tab', { name: 'Applaudimètre' }).click()
  // The button that opens the screen only exists once there is a vote.
  await page.getByRole('button', { name: /new vote/i }).click()
  const [display] = await Promise.all([
    app.waitForEvent('window'),
    page.getByRole('button', { name: /show on screen/i }).click()
  ])
  await display.waitForLoadState('domcontentloaded')
  const screen = display.getByTestId('vote-display')
  const title = display.getByTestId('vote-display-title')
  const subtitle = display.getByTestId('vote-display-subtitle')
  const choices = display.getByTestId('vote-display-choices')

  // The operator window drives the screen through the main process. Here each state is sent
  // by hand, the same way.
  // A screenshot taken while a screen fades in shows it half there: wait for the fade.
  const shotOfDisplay = async (name: string): Promise<void> => {
    if (!shotsDir) return
    await display.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished)
      )
    )
    await shot(name, display)
  }
  type DisplayState = Parameters<typeof window.api.updateVoteDisplay>[0]
  const show = (state: DisplayState): Promise<void> =>
    page.evaluate((next) => window.api.updateVoteDisplay(next), state)
  const heard = [
    { label: 'Le dragon', level: 0.55 },
    { label: 'La forêt', level: 0.8 },
    { label: 'Le château', level: null }
  ]
  const all = [heard[0], heard[1], { label: 'Le château', level: 0.78 }]

  await show({ phase: 'ready', labels: all.map((bar) => bar.label) })
  await expect(title).toHaveText('Faites votre choix')
  await expect(choices).toHaveText('Le dragon/La forêt/Le château')
  // The typeface ships with the app: it must load with no network and under the page's
  // security policy.
  expect(
    await display.evaluate(async () => {
      await document.fonts.ready
      return document.fonts.check('700 40px Cinzel')
    })
  ).toBe(true)
  await shotOfDisplay('choix-1-annonce')

  // A choice too long for one line wraps between its words; nothing is pushed off the
  // screen. The short choice next to it shows what one line measures.
  await show({
    phase: 'ready',
    labels: ['Le dragon', 'La traversée de la forêt interdite par le vieux chemin des charbonniers']
  })
  const boxes = await display.evaluate(() =>
    [...document.querySelectorAll('.vote-display__choice')].map((choice) => {
      const box = choice.getBoundingClientRect()
      return { left: box.left, right: box.right, height: box.height, width: window.innerWidth }
    })
  )
  expect(boxes).toHaveLength(2)
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(box.width)
  }
  expect(boxes[1].height).toBeGreaterThan(boxes[0].height * 1.8)
  await shotOfDisplay('choix-1b-choix-long')

  await show({ phase: 'recording', takeNumber: 2, label: 'La forêt' })
  await expect(title).toHaveText('Qui choisit La forêt\u00a0?')
  await shotOfDisplay('choix-2-ecoute')

  await show({ phase: 'heard', takeNumber: 2, bars: heard })
  await expect(title).toHaveText('La forêt')
  await expect(display.getByTestId('vote-display-bar-2')).toHaveAttribute('data-lit', 'true')
  await expect(display.getByTestId('vote-display-bar-3')).toHaveAttribute('data-heard', 'false')
  await shotOfDisplay('choix-3-entendu')

  await show({
    phase: 'choice',
    takeNumber: 2,
    bars: [heard[0], heard[1], { label: 'Le château', level: 0.3 }]
  })
  await expect(display.getByTestId('vote-display-kicker')).toHaveText('Votre choix')
  await expect(title).toHaveText('La forêt')
  await shotOfDisplay('choix-4-choix')

  await show({ phase: 'shared', takeNumbers: [2, 3], bars: all })
  await expect(title).toHaveText('Le choix est partagé')
  await expect(subtitle).toHaveText('entre La forêt et Le château')
  await expect(screen).toHaveAttribute('data-phase', 'shared')
  await shotOfDisplay('choix-5-partage')

  // Nothing on it counts or ranks.
  expect(await screen.textContent()).not.toMatch(/\d|win|score/i)

  await Promise.all([
    display.waitForEvent('close'),
    page.evaluate(() => window.api.closeVoteDisplay())
  ])
  expect(pageErrors()).toEqual([])
})

// --- "Cible": the public holds its volume inside a band ------------------------------------------

async function setTargetField(name: string, value: string): Promise<void> {
  const field = page.getByTestId(`target-${name}`)
  await field.fill(value)
  await field.press('Enter')
}

test('Cible: an attempt runs on the real meter and ends on a verdict', async () => {
  await page.getByRole('tab', { name: 'Cible' }).click()
  // No practice and a short recording, to keep the test short: 3 s of countdown, 2 s measured.
  await setTargetField('practiceSeconds', '0')
  await setTargetField('recordingSeconds', '2')
  await setTargetField('centre', '40')
  await setTargetField('width', '30')
  await expect(page.getByTestId('target-band')).toHaveText('Target 25 to 55')
  // Saved as they are set, in the app's own folder.
  await expect
    .poll(() => page.evaluate(() => window.api.getTargetSettings()))
    .toMatchObject({ centre: 40, width: 30, practiceSeconds: 0, recordingSeconds: 2 })

  // Needs a real audio input, like the soundcheck tests above. The fast level arrives ten
  // times per second once the meter runs.
  await expect(page.getByTestId('target-start')).toBeEnabled({ timeout: 10_000 })
  await expect(page.getByTestId('target-level')).toHaveText(/^\d+$/, { timeout: 5000 })

  await page.getByTestId('target-start').click()
  await expect(page.getByTestId('target-status')).toHaveText(/Recording starts in \d\./)
  await expect(page.getByTestId('target-centre')).toBeDisabled()
  await expect(page.getByTestId('target-status')).toHaveText(/Recording: \d+ % in the target/, {
    timeout: 5000
  })
  const result = page.getByTestId('target-result')
  await expect(result).toHaveText(/(Passed|Missed) · \d+ % of the recording in the target/, {
    timeout: 5000
  })
  // The verdict follows from the percentage and the rule shown next to it.
  const [, percent, rule] = /(\d+) % of the recording.*needs (\d+) %/.exec(
    (await result.textContent()) ?? ''
  )!
  await expect(result).toHaveAttribute('data-passed', String(Number(percent) >= Number(rule)))

  await page.getByRole('button', { name: 'Clear the result' }).click()
  await expect(result).toBeHidden()
  await expect(page.getByTestId('target-centre')).toBeEnabled()
  expect(pageErrors()).toEqual([])
})

test('Cible: the audience screen shows the gauge, the target and the verdict', async () => {
  await page.getByRole('tab', { name: 'Cible' }).click()
  const [display] = await Promise.all([
    app.waitForEvent('window'),
    page.getByRole('button', { name: /show on screen/i }).click()
  ])
  await display.waitForLoadState('domcontentloaded')
  const screen = display.getByTestId('vote-display')
  const title = display.getByTestId('vote-display-title')
  const kicker = display.getByTestId('vote-display-kicker')
  const gauge = display.getByTestId('target-display-gauge')

  // Opened from the Cible tab, the window starts on the target, with the band set above.
  await expect(screen).toHaveAttribute('data-phase', 'target-ready')
  await expect(kicker).toHaveText('La cible')
  await expect(gauge).toHaveAttribute('data-live', 'false')

  type DisplayState = Parameters<typeof window.api.updateVoteDisplay>[0]
  const show = (state: DisplayState): Promise<void> =>
    page.evaluate((next) => window.api.updateVoteDisplay(next), state)
  // Screenshots wait for the fade of a new phase and for the needle to reach its place, but
  // not for the rule that empties over a whole phase.
  const shotOfDisplay = async (name: string): Promise<void> => {
    if (!shotsDir) return
    await display.waitForTimeout(900)
    await shot(name, display)
  }
  // Where things are drawn, as fractions of the track's height, counted from its bottom: the
  // gauge is a column, quiet at the bottom and loud at the top.
  const drawn = (): Promise<{ low: number; high: number; needle: number; fill: number }> =>
    display.evaluate(() => {
      const box = (selector: string): DOMRect =>
        document.querySelector(selector)!.getBoundingClientRect()
      const track = box('.target-gauge__track')
      const band = box('.target-gauge__band')
      const needle = box('.target-gauge__needle > span')
      const fill = box('.target-gauge__fill')
      const up = (y: number): number => (track.bottom - y) / track.height
      return {
        low: up(band.bottom),
        high: up(band.top),
        needle: up(needle.top + needle.height / 2),
        fill: up(fill.top)
      }
    })
  const fillColour = (): Promise<string> =>
    display.evaluate(
      () => getComputedStyle(document.querySelector('.target-gauge__fill')!).backgroundColor
    )

  // A column: taller than it is wide, and whole inside the window with its two captions.
  const shape = await display.evaluate(() => {
    const track = document.querySelector('.target-gauge__track')!.getBoundingClientRect()
    const gaugeBox = document.querySelector('.target-gauge')!.getBoundingClientRect()
    return {
      tall: track.height / track.width,
      top: gaugeBox.top,
      bottom: gaugeBox.bottom,
      right: gaugeBox.right,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight
    }
  })
  expect(shape.tall).toBeGreaterThan(3)
  expect(shape.top).toBeGreaterThanOrEqual(0)
  expect(shape.bottom).toBeLessThanOrEqual(shape.windowHeight)
  expect(shape.right).toBeLessThanOrEqual(shape.windowWidth)

  await shotOfDisplay('cible-1-attente')

  await show({
    phase: 'target-practice',
    gauge: { level: 0.3, low: 0.5, high: 0.7, inside: false, heat: 1 },
    durationMs: 60_000
  })
  await expect(kicker).toHaveText('Entraînement')
  await expect(title).toHaveText('Trouvez le bon volume')
  await expect(gauge).toHaveAttribute('data-inside', 'false')
  // The band, the needle and the top of the column are drawn where the numbers say.
  await expect.poll(async () => (await drawn()).needle).toBeCloseTo(0.3, 2)
  const outside = await drawn()
  expect(outside.low).toBeCloseTo(0.5, 2)
  expect(outside.high).toBeCloseTo(0.7, 2)
  expect(outside.fill).toBeCloseTo(0.3, 2)
  // Far from the target: red.
  await expect.poll(fillColour).toBe('rgb(214, 46, 40)')
  await shotOfDisplay('cible-2-loin')

  // Just out of it: on the way from green to red.
  await show({
    phase: 'target-practice',
    gauge: { level: 0.74, low: 0.5, high: 0.7, inside: false, heat: 0.5 },
    durationMs: 60_000
  })
  await expect.poll(fillColour).toBe('rgb(240, 171, 47)')
  await shotOfDisplay('cible-2b-proche')

  await show({
    phase: 'target-countdown',
    gauge: { level: 0.58, low: 0.5, high: 0.7, inside: true, heat: 0 },
    secondsLeft: 3
  })
  await expect(kicker).toHaveText('Préparez-vous')
  await expect(title).toHaveText('3')
  await expect(gauge).toHaveAttribute('data-inside', 'true')
  await expect.poll(async () => (await drawn()).needle).toBeCloseTo(0.58, 2)
  // In the target: green.
  await expect.poll(fillColour).toBe('rgb(58, 190, 92)')
  await shotOfDisplay('cible-3-decompte')

  await show({
    phase: 'target-recording',
    gauge: { level: 0.62, low: 0.5, high: 0.7, inside: true, heat: 0 },
    durationMs: 60_000
  })
  await expect(title).toHaveText('Restez dans la cible')
  await shotOfDisplay('cible-4-mesure')

  // The verdict is a word: no share of time, no number, no gauge.
  await show({ phase: 'target-result', passed: true })
  await expect(screen).toHaveText('Réussi')
  await expect(gauge).toBeHidden()
  await shotOfDisplay('cible-5-reussi')

  await show({ phase: 'target-result', passed: false })
  await expect(screen).toHaveText('Manqué')
  await shotOfDisplay('cible-6-manque')

  // A real attempt drives this window too: started in the operator window, it shows here.
  await setTargetField('practiceSeconds', '0')
  await setTargetField('recordingSeconds', '2')
  await expect(page.getByTestId('target-start')).toBeEnabled({ timeout: 10_000 })
  await page.getByTestId('target-start').click()
  await expect(screen).toHaveAttribute('data-phase', 'target-countdown')
  await expect(gauge).toHaveAttribute('data-live', 'true')
  await expect(screen).toHaveAttribute('data-phase', 'target-recording', { timeout: 5000 })
  await expect(screen).toHaveAttribute('data-phase', 'target-result', { timeout: 5000 })
  await expect(screen).toHaveText(/^(Réussi|Manqué)$/)
  // The operator still reads the share of time behind the verdict.
  await expect(page.getByTestId('target-result')).toHaveText(/\d+ % of the recording/)
  await page.getByRole('button', { name: 'Clear the result' }).click()
  await expect(screen).toHaveAttribute('data-phase', 'target-ready')

  await Promise.all([
    display.waitForEvent('close'),
    page.evaluate(() => window.api.closeVoteDisplay())
  ])
  expect(pageErrors()).toEqual([])
})

// --- "Ambiance": the audience screen rests on a background ---------------------------------------

test('Ambiance: a picture and a looping video fill the audience screen', async () => {
  const mediaDir = join(userDataDir, 'ambiance')
  await mkdir(mediaDir, { recursive: true })
  const picturePath = join(mediaDir, 'La taverne #1.png')
  const videoPath = join(mediaDir, 'feu.webm')
  await writeFile(picturePath, gradientPng(640, 360))
  // No video file ships with the tests and none can be written by hand: the app's own
  // Chromium records one, half a second of a canvas changing colour.
  const videoBytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const context = canvas.getContext('2d')!
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' })
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => chunks.push(event.data)
    const stopped = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    const start = performance.now()
    await new Promise<void>((resolve) => {
      const draw = (): void => {
        const elapsed = (performance.now() - start) / 500
        context.fillStyle = `hsl(${20 + 25 * elapsed} 85% ${25 + 30 * elapsed}%)`
        context.fillRect(0, 0, canvas.width, canvas.height)
        if (elapsed < 1) requestAnimationFrame(draw)
        else resolve()
      }
      draw()
    })
    recorder.stop()
    await stopped
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
  })
  expect(videoBytes.length).toBeGreaterThan(500)
  await writeFile(videoPath, Buffer.from(videoBytes))

  // The formats the panel announces are those this Chromium decodes.
  expect(
    await page.evaluate(() => {
      const video = document.createElement('video')
      return ['video/mp4; codecs="avc1.42E01E"', 'video/webm; codecs="vp9"'].map((type) =>
        video.canPlayType(type)
      )
    })
  ).toEqual(['probably', 'probably'])

  await page.getByRole('tab', { name: 'Ambiance' }).click()
  // Nothing yet: the stone alone, selected.
  await expect(page.getByTestId('ambient-tile-none')).toHaveAttribute('aria-pressed', 'true')

  // The native file picker is stubbed, as for the tracks. A file the screen cannot show is
  // left out even if the picker returns it.
  await app.evaluate(
    ({ dialog }, filePaths) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths
      })) as typeof dialog.showOpenDialog
    },
    [picturePath, join(mediaDir, 'notes.txt'), videoPath]
  )
  await page.getByTestId('ambient-add').click()
  const tiles = page.locator('[data-testid^="ambient-tile-"]')
  await expect(tiles).toHaveCount(3)
  const pictureTile = tiles.nth(1)
  const videoTile = tiles.nth(2)
  await expect(pictureTile).toHaveText('La taverne #1.png')
  await expect(videoTile).toHaveText('feu.webm')
  // The first file added is selected, and the list is saved as it changes.
  await expect(pictureTile).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(() => page.evaluate(() => window.api.getAmbientSettings()))
    .toMatchObject({ items: [{ path: picturePath }, { path: videoPath }], fit: 'cover' })
  // Both thumbnails are really drawn: the files are read through the app's own scheme, under
  // the page's security policy.
  await expect
    .poll(() => pictureTile.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(640)
  await expect
    .poll(() => videoTile.locator('video').evaluate((video: HTMLVideoElement) => video.videoWidth))
    .toBe(320)
  await shot('ambiance-1-panneau')

  const [display] = await Promise.all([
    app.waitForEvent('window'),
    page.getByTestId('ambient-open').click()
  ])
  await display.waitForLoadState('domcontentloaded')
  const screen = display.getByTestId('vote-display')
  const ambient = display.getByTestId('ambient-display')
  const media = display.getByTestId('ambient-display-media')
  const shotOfDisplay = async (name: string): Promise<void> => {
    if (!shotsDir) return
    await display.waitForTimeout(900)
    await shot(name, display)
  }

  // The picture, over the whole window, and not a word on it.
  await expect(screen).toHaveAttribute('data-phase', 'ambient')
  await expect(ambient).toHaveAttribute('data-shown', 'image')
  await expect(screen).toHaveText('')
  const covers = (): Promise<boolean> =>
    media.evaluate((element) => {
      const box = element.getBoundingClientRect()
      return (
        box.left === 0 &&
        box.top === 0 &&
        box.width === window.innerWidth &&
        box.height === window.innerHeight
      )
    })
  expect(await covers()).toBe(true)
  await expect(media).toHaveCSS('object-fit', 'cover')
  await expect(media).toHaveCSS('opacity', '1')
  await shotOfDisplay('ambiance-2-image')

  // Shown whole instead of filling the screen.
  await page.getByTestId('ambient-fit-contain').click()
  await expect(media).toHaveCSS('object-fit', 'contain')
  await page.getByTestId('ambient-fit-cover').click()
  await expect(media).toHaveCSS('object-fit', 'cover')

  // Another background is picked in the panel: the screen follows. A video plays by itself,
  // without sound, and starts again when it ends.
  await videoTile.click()
  await expect(ambient).toHaveAttribute('data-shown', 'video')
  expect(await covers()).toBe(true)
  const playback = (): Promise<{ time: number; paused: boolean; muted: boolean; loop: boolean }> =>
    media.evaluate((video: HTMLVideoElement) => ({
      time: video.currentTime,
      paused: video.paused,
      muted: video.muted,
      loop: video.loop
    }))
  await expect.poll(async () => (await playback()).time).toBeGreaterThan(0)
  expect(await playback()).toMatchObject({ paused: false, muted: true, loop: true })
  // Half a second of video, watched for two seconds: still playing means it looped.
  const restarts = await media.evaluate(
    (video: HTMLVideoElement) =>
      new Promise<number>((resolve) => {
        let count = 0
        let last = video.currentTime
        video.addEventListener('timeupdate', () => {
          if (video.currentTime < last) count++
          last = video.currentTime
        })
        setTimeout(() => resolve(count), 2000)
      })
  )
  expect(restarts).toBeGreaterThanOrEqual(1)
  expect((await playback()).paused).toBe(false)
  await shotOfDisplay('ambiance-3-video')

  // The target takes the screen, then the ambiance takes it back, in the same window.
  await page.getByRole('tab', { name: 'Cible' }).click()
  await page.getByRole('button', { name: /show on screen/i }).click()
  await expect(screen).toHaveAttribute('data-phase', 'target-ready')
  // Picking a background meanwhile prepares the next ambiance and leaves the screen alone.
  await page.getByRole('tab', { name: 'Ambiance' }).click()
  await page.getByTestId('ambient-tile-none').click()
  await expect(page.getByTestId('ambient-tile-none')).toHaveAttribute('aria-pressed', 'true')
  await display.waitForTimeout(300)
  await expect(screen).toHaveAttribute('data-phase', 'target-ready')
  await page.getByTestId('ambient-open').click()
  await expect(screen).toHaveAttribute('data-phase', 'ambient')
  // The stone alone.
  await expect(ambient).toHaveAttribute('data-shown', 'none')
  expect(app.windows()).toHaveLength(2)
  await shotOfDisplay('ambiance-4-pierre')

  // A file that has gone: the panel says so when it is shown again, and the screen keeps to
  // the stone instead of a broken picture.
  await rm(picturePath)
  await page.getByRole('tab', { name: 'Notes' }).click()
  await page.getByRole('tab', { name: 'Ambiance' }).click()
  await expect(pictureTile).toHaveAttribute('data-missing', 'true')
  await expect(pictureTile).toContainText('File not found')
  await pictureTile.click()
  await expect(ambient).toHaveAttribute('data-shown', 'none')
  await expect(display.getByTestId('ambient-display-media')).toHaveCount(0)

  // Removing it leaves the video, and the stone on screen.
  await page.getByRole('button', { name: 'Remove La taverne #1.png' }).click()
  await expect(tiles).toHaveCount(2)
  await expect
    .poll(() => page.evaluate(() => window.api.getAmbientSettings()))
    .toMatchObject({ items: [{ path: videoPath }], selectedId: null })

  await Promise.all([
    display.waitForEvent('close'),
    page.evaluate(() => window.api.closeVoteDisplay())
  ])
  expect(pageErrors()).toEqual([])
})
