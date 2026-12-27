import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

// A note is saved a moment after the last keystroke (600 ms, NOTE_SAVE_DELAY_MS). Closing the
// window inside that moment must not lose it: the renderer sends what is pending when the
// window unloads, and the main process does not quit while a file is still being written.
// Neither half can be shown by a unit test, because the question is whether a message sent by
// a window that is closing is still delivered and handled. So: the real app, the real close.

const PLAYLIST = 'close test'
const NOTE = 'typed right before closing'

let app: ElectronApplication | null = null
let userDataDir: string

test.beforeAll(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'bbf-e2e-close-'))
  await mkdir(join(userDataDir, 'playlists'))
  await writeFile(
    join(userDataDir, 'playlists', `${PLAYLIST}.json`),
    JSON.stringify({ tracks: [{ id: 't1', filePath: __filename }] })
  )
})

test.afterAll(async () => {
  await app?.close().catch(() => {})
  await rm(userDataDir, { recursive: true, force: true })
})

test('a note typed just before closing the window is in the saved playlist', async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...(process.env as Record<string, string>), BBF_USER_DATA_DIR: userDataDir }
  })
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  expect(userData).toBe(userDataDir)

  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // Intended on a machine without the USB microphone, and modal: acknowledge it (see app.spec.ts).
  const fallbackWarning = page.getByRole('alertdialog', { name: 'Microphone fallback' })
  await page.addLocatorHandler(fallbackWarning, async () => {
    await fallbackWarning.getByRole('button', { name: 'OK' }).click()
  })

  await page.getByTestId(`playlist-row-${PLAYLIST}`).click()
  await page.getByRole('button', { name: /load into deck a/i }).click()
  const deckA = page.getByTestId('queue-drop-zone').first()
  await expect(deckA.getByTestId('queue-bound-playlist')).toHaveText(PLAYLIST)
  await deckA.getByTestId('queue-track-row-0').click()

  const exited = app.waitForEvent('close')
  const typedAt = Date.now()
  await page.getByRole('textbox', { name: /track notes/i }).fill(NOTE)
  // What the close button of the window does.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  const closedAfterMs = Date.now() - typedAt
  await exited
  app = null

  // Well inside the 600 ms: the timer cannot be what saved the note.
  expect(closedAfterMs).toBeLessThan(400)
  const saved = JSON.parse(
    await readFile(join(userDataDir, 'playlists', `${PLAYLIST}.json`), 'utf8')
  ) as { tracks: { id: string; filePath: string; note?: string }[] }
  expect(saved.tracks).toEqual([{ id: 't1', filePath: __filename, note: NOTE }])
})
