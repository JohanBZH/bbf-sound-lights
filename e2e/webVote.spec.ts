import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  ADMIN,
  goIsAvailable,
  startRealVoteServer,
  type RealVoteServer
} from '../src/main/test/realVoteServer'

// The web vote panel in the built app, against the real service (polling-app, built and run
// on this machine for the test). What only this file can check: that the page, which is not
// allowed to reach the network, gets everything through the main process; that the panel
// follows what phones do; and that the playlists really give and take height.
//
// Needs a display (see app.spec.ts) and the Go toolchain: skipped without it.
//
// The app is started with `--password-store=basic`: Chromium then uses no system keychain,
// so this run leaves nothing in the keyring of whoever runs it. For the app that means "this
// machine cannot protect a session", which is one of the two cases to show; the other one
// (a real keychain) is covered by the unit tests of the vault.

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let page: Page
let userDataDir: string
let server: RealVoteServer
let available = false

const shotsDir = process.env.BBF_E2E_SHOTS
const shot = async (name: string, of: Page = page): Promise<void> => {
  if (!shotsDir) return
  await mkdir(shotsDir, { recursive: true })
  // The screens of the audience window fade in: a picture taken mid-fade is unreadable.
  await of.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})))
  )
  await of.screenshot({ path: join(shotsDir, `${name}.png`) })
}

test.beforeAll(async () => {
  available = await goIsAvailable()
  if (!available) return
  server = await startRealVoteServer()
  userDataDir = await mkdtemp(join(tmpdir(), 'bbf-e2e-vote-'))
  app = await electron.launch({
    args: ['--password-store=basic', '.'],
    env: { ...(process.env as Record<string, string>), BBF_USER_DATA_DIR: userDataDir }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const fallbackWarning = page.getByRole('alertdialog', { name: 'Microphone fallback' })
  await page.addLocatorHandler(fallbackWarning, async () => {
    await fallbackWarning.getByRole('button', { name: 'OK' }).click()
  })
})

test.afterAll(async () => {
  await app?.close().catch(() => {})
  await server?.stop()
  if (userDataDir) await rm(userDataDir, { recursive: true, force: true })
})

test.beforeEach(() => {
  test.skip(!available, 'the Go toolchain is not installed')
})

const height = async (testId: string, nth = 0): Promise<number> =>
  (await page.getByTestId(testId).nth(nth).boundingBox())!.height

async function dragHandle(dy: number): Promise<void> {
  const box = (await page.getByTestId('resize-handle').boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + dy, { steps: 12 })
  await page.mouse.up()
}

test('the header chooses what sits above the decks: pads, vote, lights or nothing', async () => {
  const pads = page.locator('[data-testid^="pad-"]')
  await expect(pads.first()).toBeVisible()
  await expect(page.getByTestId('top-tab-pads')).toHaveAttribute('aria-selected', 'true')
  // The save button now lives with the presets, as an icon with a name.
  const save = page.getByTestId('preset-manager').getByRole('button', { name: 'Save preset' })
  await expect(save).toBeVisible()
  await expect(save).toHaveText('')
  await shot('vote-0-header-pads')

  const playlists = page.getByTestId('queue-drop-zone')
  const withPads = (await playlists.first().boundingBox())!.height

  await page.getByTestId('top-tab-off').click()
  await expect(pads).toHaveCount(0)
  // Nothing above them: the playlists take the height the pads had.
  expect((await playlists.first().boundingBox())!.height).toBeGreaterThan(withPads + 100)
  await shot('vote-0-header-off')

  await page.getByTestId('top-tab-vote').click()
  await expect(page.getByTestId('web-vote-screen')).toBeVisible()
  await expect(pads).toHaveCount(0)
  await expect(playlists).toHaveCount(2)
})

test('signing in: a refusal is said in a sentence, then the panel is connected', async () => {
  await expect(page.getByTestId('web-vote-status')).toHaveText('Not signed in')
  // No keychain in this run: the app says it will not keep the session, and why.
  await expect(page.getByTestId('web-vote-no-keychain')).toBeVisible()
  await expect(page.getByTestId('web-vote-remember')).toBeDisabled()
  // The form starts on the show's own service. Nothing is sent there by this test: the
  // address is replaced before the first sign-in.
  await expect(page.getByTestId('web-vote-server')).toHaveValue('https://missgameever.fun')
  await shot('vote-1-sign-in')

  await page.getByTestId('web-vote-server').fill('http://vote.example')
  await page.getByTestId('web-vote-name').fill(ADMIN.name)
  await page.getByTestId('web-vote-password').fill(ADMIN.password)
  await page.getByTestId('web-vote-sign-in-submit').click()
  // Plain http to another machine: refused before anything is sent.
  await expect(page.getByTestId('web-vote-sign-in-problem')).toContainText('https://')

  await page.getByTestId('web-vote-server').fill(server.url)
  await page.getByTestId('web-vote-password').fill('pas le bon mot de passe')
  await page.getByTestId('web-vote-sign-in-submit').click()
  await expect(page.getByTestId('web-vote-sign-in-problem')).toHaveText('Wrong name or password.')

  await page.getByTestId('web-vote-password').fill(ADMIN.password)
  await page.getByTestId('web-vote-sign-in-submit').click()
  await expect(page.getByTestId('web-vote-status')).toContainText(`Connected as ${ADMIN.name}`)
  await expect(page.getByTestId('web-vote-no-room')).toBeVisible()
  await shot('vote-2-no-room')
})

test('what is kept on this machine: the address and the name, nothing secret', async () => {
  const settings = JSON.parse(
    await readFile(join(userDataDir, 'web-vote-settings.json'), 'utf-8')
  ) as Record<string, unknown>
  expect(Object.keys(settings).sort()).toEqual(['height', 'name', 'server'])
  expect(settings).toMatchObject({ server: server.url, name: ADMIN.name })
  // No keychain, so no session file at all.
  expect(await readdir(userDataDir)).not.toContain('web-vote-session.bin')
  // And the page never holds the session: it has no way to read it.
  const leaked = await page.evaluate(() => JSON.stringify(Object.keys(window.api)))
  expect(leaked).not.toMatch(/token|session"/i)
})

test('a programme is prepared, saved on the server, and opens the room', async () => {
  await page.getByTestId('web-vote-tab-prepare').click()
  await page.getByTestId('web-vote-programme-new').click()
  await page.getByTestId('web-vote-programme-name').fill('La nuit du dragon')
  await page.getByTestId('web-vote-programme-limit').fill('40')

  const add = async (text: string, choices: string): Promise<void> => {
    await page.getByTestId('programme-question-add-text').fill(text)
    await page.getByTestId('programme-question-add-choices').fill(choices)
    await page.getByTestId('programme-question-add-submit').click()
  }
  await add('Le dragon', 'Oui')
  // The same rule as the service, said next to the field.
  await expect(page.getByTestId('programme-question-add-problem')).toContainText('two choices')
  await add('Le dragon est-il épargné ?', 'Oui / Non')
  await add('Qui porte la couronne ?', 'La reine Aliénor / Le chevalier noir / Personne')
  await expect(page.getByTestId('programme-question-1')).toContainText('3 choices')
  await expect(page.getByTestId('web-vote-programme-dirty')).toHaveText('Not saved yet.')
  // Not before it is saved: the room is opened from what the server holds.
  await expect(page.getByTestId('web-vote-open-with')).toBeDisabled()

  await page.getByTestId('web-vote-programme-save').click()
  await expect(page.getByTestId('web-vote-programme-dirty')).toHaveText('Saved.')
  await expect(page.getByTestId('web-vote-programmes')).toContainText('2 questions · limit 40')
  await shot('vote-3-prepare')

  await page.getByTestId('web-vote-open-with').click()
  // Back on Live, with the room and the two questions waiting.
  await expect(page.getByTestId('web-vote-room-title')).toHaveText('La nuit du dragon')
  await expect(page.getByTestId('web-vote-code')).toHaveText(/^\d{3} \d{3}$/)
  await expect(page.getByTestId('web-vote-phones')).toHaveText('0 / 40 phones')
  await expect(page.getByTestId('waiting-row-1')).toContainText('Qui porte la couronne ?')
  // The QR code is a picture fetched by the main process: the page could not have.
  const qr = page.getByTestId('web-vote-qr')
  await expect(qr).toBeVisible()
  expect(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(50)
})

test('the playlists and the gauges are resized by the bar under the vote', async () => {
  const before = { pane: await height('resizable-pane'), deck: await height('queue-drop-zone') }
  await dragHandle(90)
  const taller = { pane: await height('resizable-pane'), deck: await height('queue-drop-zone') }
  expect(taller.pane - before.pane).toBeGreaterThan(80)
  // What the vote takes, the playlists give: same pixels, the other way.
  expect(before.deck - taller.deck).toBeGreaterThan(80)
  await shot('vote-4-taller')

  await dragHandle(-150)
  const shorter = { pane: await height('resizable-pane'), deck: await height('queue-drop-zone') }
  expect(taller.pane - shorter.pane).toBeGreaterThan(140)
  expect(shorter.deck - taller.deck).toBeGreaterThan(140)

  // Saved once the drag ends, with the rest of the vote's settings.
  await expect
    .poll(async () => {
      const text = await readFile(join(userDataDir, 'web-vote-settings.json'), 'utf-8')
      return (JSON.parse(text) as { height: number }).height
    })
    .toBe(Math.round(shorter.pane))
  await dragHandle(60)
})

test('phones join and vote: the panel follows without being asked', async () => {
  const code = (await page.getByTestId('web-vote-code').innerText()).replace(/\s/g, '')
  const phones = await Promise.all([1, 2, 3, 4, 5].map(() => server.phone(code)))
  await expect(page.getByTestId('web-vote-phones')).toHaveText('5 / 40 phones')

  // The second question first: the order of the list is the operator's to change.
  await page.getByTestId('waiting-up-1').click()
  await expect(page.getByTestId('waiting-row-0')).toContainText('Qui porte la couronne ?')
  await page.getByTestId('waiting-push-0').click()
  await expect(page.getByTestId('web-vote-live-text')).toHaveText('Qui porte la couronne ?')
  // One question at a time.
  await expect(page.getByTestId('waiting-push-0')).toBeDisabled()

  const token = await server.signIn(ADMIN.name, ADMIN.password)
  const state = (await server.call('GET', '/api/admin/state', { token })).data as {
    question: { id: number }
  }
  const votes = [0, 0, 0, 1]
  for (const [index, choice] of votes.entries()) {
    expect(await phones[index].vote(state.question.id, choice)).toBe(200)
  }
  await expect(page.getByTestId('web-vote-votes')).toContainText('4 votes · 80 % of the room')
  await expect(page.getByTestId('web-vote-count-0')).toHaveText('3')
  await expect(page.getByTestId('web-vote-count-1')).toHaveText('1')
  await expect(page.getByTestId('web-vote-count-2')).toHaveText('0')
  await shot('vote-5-live')
})

test('the audience screen shows how to join, the question, then the result on request', async () => {
  const [display] = await Promise.all([
    app.waitForEvent('window'),
    page.getByTestId('web-vote-qr-on-screen').click()
  ])
  await display.waitForLoadState('domcontentloaded')
  const code = await page.getByTestId('web-vote-code').innerText()
  await expect(display.getByTestId('web-display-code')).toHaveText(code)
  await expect(display.getByTestId('web-display-host')).toHaveText(new URL(server.url).host)
  await expect(display.getByTestId('web-display-qr')).toBeVisible()
  await shot('vote-6-screen-join', display)

  await page.getByTestId('web-vote-question-on-screen').click()
  await expect(display.getByTestId('web-display-text')).toHaveText('Qui porte la couronne ?')
  await expect(display.getByTestId('vote-display-choices')).toContainText('Le chevalier noir')
  await shot('vote-7-screen-question', display)
  // No count on the audience screen while the vote is open, nor ever.
  await expect(display.getByTestId('vote-display')).not.toContainText(/\b3\b/)

  await page.getByTestId('web-vote-close-question').click()
  await expect(page.getByTestId('web-vote-outcome')).toHaveText('Choix : La reine Aliénor')
  // Closing does not announce anything: the question leaves the screen, the result is not
  // shown until the operator asks.
  await expect(display.getByTestId('vote-display')).toHaveAttribute('data-phase', 'ambient')
  await shot('vote-8-closed')

  await page.getByTestId('web-vote-result-on-screen').click()
  await expect(display.getByTestId('vote-display')).toHaveAttribute('data-phase', 'choice')
  await expect(display.getByTestId('vote-display-title')).toHaveText('La reine Aliénor')
  await expect(display.getByTestId('vote-display-kicker')).toHaveText('Votre choix')
  await shot('vote-9-screen-result', display)
})

test('reduced to a strip while the pads are back, and the room goes on', async () => {
  await page.getByTestId('top-tab-pads').click()
  await expect(page.locator('[data-testid^="pad-"]').first()).toBeVisible()
  const strip = page.getByTestId('web-vote-strip')
  await expect(strip).toContainText('5 / 40')
  await expect(page.getByTestId('web-vote-strip-question')).toContainText('1 waiting')
  await shot('vote-10-strip')

  await page.getByTestId('web-vote-strip-open').click()
  await expect(page.getByTestId('web-vote-screen')).toBeVisible()
  await expect(strip).toHaveCount(0)
})

test('history keeps what was chosen', async () => {
  await page.getByTestId('web-vote-tab-history').click()
  const show = page.getByTestId('web-vote-show-0')
  await expect(show).toContainText('La nuit du dragon')
  await expect(show).toContainText('Choix : La reine Aliénor')
  await shot('vote-11-history')
  await page.getByTestId('web-vote-tab-live').click()
})

test('when the server stops answering the panel says so, and says what it means', async () => {
  await server.stop()
  await expect(page.getByTestId('web-vote-status')).toHaveText('The server does not answer', {
    timeout: 15_000
  })
  await expect(page.getByTestId('web-vote-unreachable')).toContainText(
    'The phones are not affected'
  )
  // The last state seen stays on screen.
  await expect(page.getByTestId('web-vote-room-title')).toHaveText('La nuit du dragon')
  await shot('vote-12-unreachable')
})
