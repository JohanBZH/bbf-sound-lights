import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Locator, Page } from 'playwright'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { startFakeWled, type FakeWled } from '../src/main/test/fakeWled'

// The lights screen shows a page served by another machine inside the app's own page. Whether
// that is allowed is decided by the built app (its security policy, Electron, the frame's
// sandbox), which no unit test runs: hence this file. The other machine is the fake WLED of
// the unit tests, on localhost.
//
// Needs a display, like the rest of the suite (see app.spec.ts).

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let page: Page
let userDataDir: string
let wled: FakeWled

const SAVED_HEIGHT = 300
const savedSettings = async (): Promise<{ address: string; height: number }> =>
  JSON.parse(await readFile(join(userDataDir, 'lights-settings.json'), 'utf-8'))

test.beforeAll(async () => {
  wled = await startFakeWled()
  wled.info = { ...wled.info, name: 'Fake stage' }
  userDataDir = await mkdtemp(join(tmpdir(), 'bbf-e2e-lights-'))
  await writeFile(
    join(userDataDir, 'lights-settings.json'),
    // A height left by an earlier run, which is not the default one.
    JSON.stringify({ address: `${wled.host}:${wled.httpPort}`, height: SAVED_HEIGHT })
  )
  app = await electron.launch({
    args: ['.'],
    env: { ...(process.env as Record<string, string>), BBF_USER_DATA_DIR: userDataDir }
  })
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  expect(userData).toBe(userDataDir)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close().catch(() => {})
  await wled?.stop()
  await rm(userDataDir, { recursive: true, force: true })
})

// Same as in app.spec.ts: with BBF_E2E_SHOTS set to a folder, screenshots of the states a test
// cannot judge by itself are kept there. Without it nothing is written.
const shotsDir = process.env.BBF_E2E_SHOTS
const shot = async (name: string): Promise<void> => {
  if (!shotsDir) return
  await mkdir(shotsDir, { recursive: true })
  await page.screenshot({ path: join(shotsDir, `${name}.png`) })
}

const pads = (): Locator => page.locator('[data-testid^="pad-"]')
const decks = (): Locator => page.getByTestId('queue-drop-zone')
// The height once it has stopped changing. A drag is a series of pointer moves, each of which
// asks React for a new height; the last of them may not be on screen yet when the drag
// returns, so the height is read until two readings 50 ms apart agree.
const paneHeight = async (): Promise<number> => {
  const read = async (): Promise<number> =>
    (await page.getByTestId('resizable-pane').boundingBox())!.height
  let height = await read()
  for (;;) {
    await page.waitForTimeout(50)
    const next = await read()
    if (next === height) return height
    height = next
  }
}

/** Presses on the bar under the lights, moves by `dy` pixels in small steps, and lets go. */
async function dragHandle(dy: number): Promise<void> {
  const box = (await page.getByTestId('resize-handle').boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + dy, { steps: 12 })
  await page.mouse.up()
}

test('the pads are shown first, and the lights take their place and only theirs', async () => {
  await expect(pads().first()).toBeVisible()
  await expect(decks()).toHaveCount(2)
  await expect(page.getByTestId('lights-screen')).toHaveCount(0)

  await page.getByTestId('top-tab-lights').click()
  await expect(pads()).toHaveCount(0)
  await expect(page.getByTestId('lights-screen')).toBeVisible()
  // Both decks are still there, under the lights.
  await expect(decks().first()).toBeVisible()
  await expect(decks().last()).toBeVisible()
})

test("WLED's page is shown inside the app once the device answers", async () => {
  await expect(page.getByTestId('lights-status')).toContainText('Fake stage · 16.1.0')
  // Inside the frame: the page the device served, not an error page and not a blocked frame.
  const wledPage = page.frameLocator('[data-testid="lights-frame"]')
  await expect(wledPage.getByRole('heading', { name: 'Fake stage' })).toBeVisible()
})

test('the page in the frame cannot reach the app', async () => {
  const frame = page.frames().find((candidate) => candidate.url().startsWith('http://127.0.0.1'))
  expect(frame).toBeDefined()
  // The bridge to the main process exists in the app's own page only.
  expect(await page.evaluate(() => typeof window.api)).toBe('object')
  expect(await frame!.evaluate(() => typeof (window as { api?: unknown }).api)).toBe('undefined')
})

test('dragging the bar under the lights changes their height, both ways', async () => {
  // The lights come back at the height an earlier run left them at.
  const start = await paneHeight()
  expect(start).toBe(SAVED_HEIGHT)
  await shot('lights-1-saved-height')
  await dragHandle(90)
  expect(await paneHeight()).toBeCloseTo(start + 90, -1)
  // The new height is on disk once the drag is over, next to the address, which is untouched.
  await expect.poll(async () => (await savedSettings()).height).toBe(await paneHeight())
  expect((await savedSettings()).address).toBe(`${wled.host}:${wled.httpPort}`)

  // Upwards the pointer travels over WLED's page, which is another document: the drag has
  // to go on all the same.
  await dragHandle(-200)
  expect(await paneHeight()).toBeCloseTo(start - 110, -1)

  // The page was not loaded again by any of it, and it answers the pointer again.
  const wledPage = page.frameLocator('[data-testid="lights-frame"]')
  await expect(wledPage.getByRole('heading', { name: 'Fake stage' })).toBeVisible()
  await expect(page.getByTestId('resizable-pane')).not.toHaveClass(/pointer-events-none/)
})

test('the lights stop growing where the decks would disappear', async () => {
  await dragHandle(3000)
  await shot('lights-2-tallest')
  const column = (await page.getByTestId('resizable-pane').locator('..').boundingBox())!
  expect(await paneHeight()).toBeLessThanOrEqual(column.height - 320 + 1)
  await expect(decks().first()).toBeVisible()
  await expect(page.getByTestId('resize-handle')).toBeInViewport()
  await dragHandle(-3000)
  expect(await paneHeight()).toBeCloseTo(160, -1)
})

test('going back to the pads removes the page, and the height is kept for next time', async () => {
  await dragHandle(140)
  const chosen = await paneHeight()
  await page.getByTestId('top-tab-pads').click()
  await expect(pads().first()).toBeVisible()
  await expect(page.getByTestId('lights-frame')).toHaveCount(0)

  await page.getByTestId('top-tab-lights').click()
  expect(await paneHeight()).toBeCloseTo(chosen, 0)
  await page.getByTestId('top-tab-pads').click()
})

test('a device that is off is a message, and the page comes by itself when it is back', async () => {
  const port = wled.httpPort
  await wled.stop()
  await page.getByTestId('top-tab-lights').click()
  await expect(page.getByTestId('lights-message')).toContainText('No WLED at')
  await expect(page.getByTestId('lights-frame')).toHaveCount(0)

  wled = await startFakeWled()
  // The new fake has another port: point the app at it the way the operator would.
  expect(wled.httpPort).not.toBe(port)
  await page.getByTestId('lights-address').fill(`${wled.host}:${wled.httpPort}`)
  await page.getByTestId('lights-connect').click()
  const wledPage = page.frameLocator('[data-testid="lights-frame"]')
  await expect(wledPage.getByRole('heading', { name: 'Fake' })).toBeVisible()
})
