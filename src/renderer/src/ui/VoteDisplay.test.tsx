// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import VoteDisplay from './VoteDisplay'
import type { VoteDisplayState } from '../../../shared/types/soundcheck'
import type { AudienceDisplayState } from '../../../shared/types/audience'
import type { TargetGauge } from '../../../shared/types/target'
import { mediaUrlForPath } from '../../../shared/mediaUrl'

let listener: ((state: AudienceDisplayState) => void) | null
let getVoteDisplayState: ReturnType<typeof vi.fn>
let closeVoteDisplay: ReturnType<typeof vi.fn>
let toggleVoteDisplayFrameless: ReturnType<typeof vi.fn>

function stubApi(getState: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      getVoteDisplayState: getState,
      closeVoteDisplay,
      toggleVoteDisplayFrameless,
      onVoteDisplayState: vi.fn((next: (state: AudienceDisplayState) => void) => {
        listener = next
        return () => {}
      })
    }
  })
}

beforeEach(() => {
  listener = null
  getVoteDisplayState = vi.fn(() =>
    Promise.resolve<VoteDisplayState>({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
  )
  closeVoteDisplay = vi.fn(() => Promise.resolve())
  toggleVoteDisplayFrameless = vi.fn(() => Promise.resolve())
  stubApi(getVoteDisplayState)
})

afterEach(cleanup)

const BARS = [
  { label: 'Pizza', level: 0.5 },
  { label: 'Sushi', level: 0.75 }
]

/** Renders the display and returns a way to push states to it, like the main process does. */
function renderDisplay(): (state: AudienceDisplayState) => void {
  stubApi(vi.fn(() => new Promise<VoteDisplayState>(() => {})))
  render(<VoteDisplay />)
  return (state) => act(() => listener!(state))
}

const title = (): HTMLElement => screen.getByTestId('vote-display-title')
const subtitle = (): HTMLElement => screen.getByTestId('vote-display-subtitle')
const choices = (): HTMLElement => screen.getByTestId('vote-display-choices')
const bar = (takeNumber: number): HTMLElement =>
  screen.getByTestId(`vote-display-bar-${takeNumber}`)
const levelOf = (takeNumber: number): string =>
  bar(takeNumber)
    .querySelector<HTMLElement>('.vote-display__bar-fill')!
    .style.getPropertyValue('--level')

describe('VoteDisplay', () => {
  it('loads the current state and announces the options', async () => {
    render(<VoteDisplay />)
    await waitFor(() => expect(title()).toHaveTextContent('Faites votre choix'))
    expect(choices()).toHaveTextContent('Pizza/Sushi')
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'ready')
  })

  it('separates the options with a slash, without "ou" or commas', () => {
    const push = renderDisplay()
    push({ phase: 'ready', labels: ['Pizza', ' Sushi ', 'Tacos'] })
    expect(choices().textContent).toBe('Pizza/Sushi/Tacos')
    expect(choices().querySelectorAll('.vote-display__choice-separator')).toHaveLength(2)
  })

  it('leaves out an option with no name instead of showing an empty slot', () => {
    const push = renderDisplay()
    push({ phase: 'ready', labels: ['Pizza', '  ', 'Tacos'] })
    expect(choices().textContent).toBe('Pizza/Tacos')
  })

  it('names three options sharing the choice the way French does', () => {
    const push = renderDisplay()
    push({
      phase: 'shared',
      takeNumbers: [1, 2, 3],
      bars: [...BARS, { label: 'Tacos', level: 0.74 }]
    })
    expect(subtitle()).toHaveTextContent('entre Pizza, Sushi et Tacos')
  })

  it('announces a choice with no options named yet', () => {
    const push = renderDisplay()
    push({ phase: 'ready', labels: [] })
    expect(title()).toHaveTextContent('Faites votre choix')
    expect(screen.queryByTestId('vote-display-choices')).toBeNull()
  })

  it('asks who chooses an option while the public is listened to', () => {
    const push = renderDisplay()
    push({ phase: 'recording', takeNumber: 1, label: 'Pizza' })
    // The space before the question mark is a non-breaking one.
    expect(title().textContent).toBe('Qui choisit Pizza\u00a0?')
    expect(subtitle().textContent).toBe('Faites-vous entendre\u00a0!')
  })

  it('shows an option that was heard as a bar among the others, the rest still empty', () => {
    const push = renderDisplay()
    push({
      phase: 'heard',
      takeNumber: 1,
      bars: [
        { label: 'Pizza', level: 0.5 },
        { label: 'Sushi', level: null }
      ]
    })

    expect(screen.getByTestId('vote-display-kicker')).toHaveTextContent('C’est entendu')
    expect(title()).toHaveTextContent('Pizza')
    expect(bar(1)).toHaveAttribute('data-lit', 'true')
    expect(bar(1)).toHaveAttribute('data-heard', 'true')
    expect(levelOf(1)).toBe('0.5')
    expect(bar(2)).toHaveAttribute('data-lit', 'false')
    expect(bar(2)).toHaveAttribute('data-heard', 'false')
    expect(bar(2)).toHaveTextContent('Sushi')
  })

  it('names the choice when one option stands out', () => {
    const push = renderDisplay()
    push({ phase: 'choice', takeNumber: 2, bars: BARS })

    expect(screen.getByTestId('vote-display-kicker')).toHaveTextContent('Votre choix')
    expect(title()).toHaveTextContent('Sushi')
    expect(bar(2)).toHaveAttribute('data-lit', 'true')
    expect(bar(1)).toHaveAttribute('data-lit', 'false')
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'choice')
  })

  it('says the choice is shared, between which options, and names none as chosen', () => {
    const push = renderDisplay()
    push({ phase: 'shared', takeNumbers: [1, 2], bars: BARS })

    expect(title()).toHaveTextContent('Le choix est partagé')
    expect(subtitle()).toHaveTextContent('entre Pizza et Sushi')
    expect(bar(1)).toHaveAttribute('data-lit', 'true')
    expect(bar(2)).toHaveAttribute('data-lit', 'true')
  })

  // The public chooses: the screen has no score, no number, and nobody "wins".
  it('never shows a score or speaks of winning, in any phase', () => {
    const push = renderDisplay()
    const states: VoteDisplayState[] = [
      { phase: 'ready', labels: ['Pizza', 'Sushi'] },
      { phase: 'recording', takeNumber: 1, label: 'Pizza' },
      { phase: 'heard', takeNumber: 1, bars: BARS },
      { phase: 'choice', takeNumber: 2, bars: BARS },
      { phase: 'shared', takeNumbers: [1, 2], bars: BARS }
    ]
    for (const state of states) {
      push(state)
      const text = screen.getByTestId('vote-display').textContent ?? ''
      expect(text).not.toMatch(/\d/)
      expect(text).not.toMatch(/win|gagn|vainqueur|score|vote/i)
    }
  })

  it('asks the main process to close the window on Escape', () => {
    render(<VoteDisplay />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closeVoteDisplay).toHaveBeenCalled()
  })

  it('toggles frameless fullscreen on double-click', () => {
    render(<VoteDisplay />)
    fireEvent.doubleClick(screen.getByTestId('vote-display'))
    expect(toggleVoteDisplayFrameless).toHaveBeenCalled()
  })
})

describe('VoteDisplay showing the target', () => {
  const GAUGE: TargetGauge = { level: 0.5, low: 0.4, high: 0.6, inside: true, heat: 0 }
  const gauge = (): HTMLElement => screen.getByTestId('target-display-gauge')
  const kicker = (): HTMLElement => screen.getByTestId('vote-display-kicker')
  const rule = (): HTMLElement => screen.getByTestId('target-display-rule')

  it('waits with the band and no needle', () => {
    const push = renderDisplay()
    push({ phase: 'target-ready', gauge: { ...GAUGE, level: null, inside: false } })
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'target-ready')
    expect(kicker()).toHaveTextContent('La cible')
    expect(gauge()).toHaveAttribute('data-live', 'false')
    expect(gauge()).toHaveAttribute('data-inside', 'false')
    expect(gauge().style.getPropertyValue('--low')).toBe('0.4')
    expect(gauge().style.getPropertyValue('--high')).toBe('0.6')
  })

  it('shows the volume on the gauge during the practice, and whether it is in the target', () => {
    const push = renderDisplay()
    push({ phase: 'target-practice', gauge: GAUGE, durationMs: 15000 })
    expect(kicker()).toHaveTextContent('Entraînement')
    expect(title()).toHaveTextContent('Trouvez le bon volume')
    expect(gauge()).toHaveAttribute('data-live', 'true')
    expect(gauge()).toHaveAttribute('data-inside', 'true')
    expect(gauge().style.getPropertyValue('--level')).toBe('0.5')

    push({
      phase: 'target-practice',
      gauge: { ...GAUGE, level: 0.2, inside: false, heat: 1 },
      durationMs: 15000
    })
    expect(gauge().style.getPropertyValue('--level')).toBe('0.2')
    expect(gauge()).toHaveAttribute('data-inside', 'false')
  })

  it('colours the gauge by its distance to the target: green inside, red far from it', () => {
    const push = renderDisplay()
    const colour = (): string => gauge().style.getPropertyValue('--heat-colour')
    push({ phase: 'target-practice', gauge: GAUGE, durationMs: 15000 })
    expect(colour()).toBe('rgb(58 190 92)')
    push({
      phase: 'target-practice',
      gauge: { ...GAUGE, level: 0.63, inside: false, heat: 1 / 3 },
      durationMs: 15000
    })
    expect(colour()).toBe('rgb(240 208 56)')
    push({
      phase: 'target-practice',
      gauge: { ...GAUGE, level: 0.9, inside: false, heat: 1 },
      durationMs: 15000
    })
    expect(colour()).toBe('rgb(214 46 40)')
    // The scale painted behind the column is green across the band.
    expect(gauge().style.getPropertyValue('--scale')).toContain(
      'rgb(58 190 92) 40.00%, rgb(58 190 92) 60.00%'
    )
  })

  it('counts down, then asks to hold the target', () => {
    const push = renderDisplay()
    push({ phase: 'target-countdown', gauge: GAUGE, secondsLeft: 3 })
    expect(kicker()).toHaveTextContent('Préparez-vous')
    expect(title()).toHaveTextContent('3')
    push({ phase: 'target-countdown', gauge: GAUGE, secondsLeft: 1 })
    expect(title()).toHaveTextContent('1')
    push({ phase: 'target-recording', gauge: GAUGE, durationMs: 10000 })
    expect(kicker()).toHaveTextContent('C’est parti')
    expect(title()).toHaveTextContent('Restez dans la cible')
  })

  it('keeps the same gauge through the whole attempt, so its needle never jumps back', () => {
    const push = renderDisplay()
    push({ phase: 'target-practice', gauge: GAUGE, durationMs: 15000 })
    const first = gauge()
    push({ phase: 'target-countdown', gauge: GAUGE, secondsLeft: 3 })
    push({ phase: 'target-countdown', gauge: GAUGE, secondsLeft: 2 })
    push({ phase: 'target-recording', gauge: GAUGE, durationMs: 10000 })
    expect(gauge()).toBe(first)
  })

  it('gives the timed phases a rule that empties over their length, and no other', () => {
    const push = renderDisplay()
    push({ phase: 'target-practice', gauge: GAUGE, durationMs: 15000 })
    expect(rule()).toHaveAttribute('data-draining', 'true')
    expect(rule().style.getPropertyValue('--duration')).toBe('15000ms')
    const practiceRule = rule()

    push({ phase: 'target-countdown', gauge: GAUGE, secondsLeft: 3 })
    expect(rule()).toHaveAttribute('data-draining', 'false')

    push({ phase: 'target-recording', gauge: GAUGE, durationMs: 10000 })
    expect(rule()).toHaveAttribute('data-draining', 'true')
    expect(rule().style.getPropertyValue('--duration')).toBe('10000ms')
    // A new element, so that the emptying starts again from full.
    expect(rule()).not.toBe(practiceRule)
  })

  it('announces a pass or a miss, and nothing else: no number, no gauge', () => {
    const push = renderDisplay()
    push({ phase: 'target-result', passed: true })
    expect(screen.getByTestId('vote-display').textContent).toBe('Réussi')
    expect(screen.queryByTestId('target-display-gauge')).toBeNull()

    push({ phase: 'target-result', passed: false })
    expect(screen.getByTestId('vote-display').textContent).toBe('Manqué')
  })

  it('goes from the target to a vote and back', () => {
    const push = renderDisplay()
    push({ phase: 'target-practice', gauge: GAUGE, durationMs: 15000 })
    push({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
    expect(title()).toHaveTextContent('Faites votre choix')
    expect(screen.queryByTestId('target-display-gauge')).toBeNull()
    push({ phase: 'target-ready', gauge: { ...GAUGE, level: null, inside: false } })
    expect(gauge()).toBeInTheDocument()
    expect(screen.queryByTestId('vote-display-choices')).toBeNull()
  })
})

describe('VoteDisplay showing an ambient background', () => {
  const PICTURE = '/shows/taverne.png'
  const media = (): HTMLElement => screen.getByTestId('ambient-display-media')

  it('shows the background and nothing else', () => {
    const push = renderDisplay()
    push({ phase: 'ambient', path: PICTURE, fit: 'cover' })
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'ambient')
    expect(media()).toHaveAttribute('src', mediaUrlForPath(PICTURE))
    expect(screen.getByTestId('vote-display').textContent).toBe('')
  })

  it('starts a new background hidden, so that it fades in like the first', () => {
    const push = renderDisplay()
    push({ phase: 'ambient', path: PICTURE, fit: 'cover' })
    fireEvent.load(media())
    const first = media()
    push({ phase: 'ambient', path: '/shows/forêt.jpg', fit: 'cover' })
    expect(media()).not.toBe(first)
    expect(screen.getByTestId('ambient-display')).toHaveAttribute('data-shown', 'loading')
  })

  it('keeps the same picture when only its placement changes', () => {
    const push = renderDisplay()
    push({ phase: 'ambient', path: PICTURE, fit: 'cover' })
    fireEvent.load(media())
    const first = media()
    push({ phase: 'ambient', path: PICTURE, fit: 'contain' })
    expect(media()).toBe(first)
    expect(screen.getByTestId('ambient-display')).toHaveAttribute('data-fit', 'contain')
    expect(screen.getByTestId('ambient-display')).toHaveAttribute('data-shown', 'image')
  })

  it('gives way to a vote and to the target, and comes back', () => {
    const push = renderDisplay()
    push({ phase: 'ambient', path: PICTURE, fit: 'cover' })
    push({ phase: 'ready', labels: ['Pizza', 'Sushi'] })
    expect(title()).toHaveTextContent('Faites votre choix')
    expect(screen.queryByTestId('ambient-display')).toBeNull()
    push({ phase: 'target-result', passed: true })
    expect(title()).toHaveTextContent('Réussi')
    push({ phase: 'ambient', path: null, fit: 'cover' })
    expect(screen.getByTestId('ambient-display')).toHaveAttribute('data-shown', 'none')
    expect(screen.queryByTestId('vote-display-title')).toBeNull()
  })
})

describe('VoteDisplay showing the secret web vote', () => {
  it('shows how to join: the QR code, the address and the code in two groups', () => {
    const push = renderDisplay()
    push({
      phase: 'web-join',
      qr: 'data:image/png;base64,iVBORw0KGgo=',
      host: 'vote.example',
      code: '482715'
    })
    expect(screen.getByTestId('vote-display')).toHaveAttribute('data-phase', 'web-join')
    expect(screen.getByTestId('web-display-qr')).toHaveAttribute(
      'src',
      'data:image/png;base64,iVBORw0KGgo='
    )
    expect(screen.getByTestId('web-display-host')).toHaveTextContent('vote.example')
    expect(screen.getByTestId('web-display-code')).toHaveTextContent('482 715')
    expect(screen.getByTestId('web-display-join')).toHaveTextContent('Scannez le code')
  })

  it('without the picture, still says where to go and which code to type', () => {
    const push = renderDisplay()
    push({ phase: 'web-join', qr: null, host: 'vote.example', code: '482715' })
    expect(screen.queryByTestId('web-display-qr')).not.toBeInTheDocument()
    expect(screen.getByTestId('web-display-join')).toHaveTextContent('Rendez-vous sur')
    expect(screen.getByTestId('web-display-join')).not.toHaveTextContent('Scannez')
    expect(screen.getByTestId('web-display-code')).toHaveTextContent('482 715')
  })

  it('shows the question and its choices, in French, and nothing about the votes', () => {
    const push = renderDisplay()
    push({
      phase: 'web-question',
      text: 'Qui porte la couronne ?',
      options: ['La reine Aliénor', 'Le chevalier noir']
    })
    expect(screen.getByTestId('web-display-text')).toHaveTextContent('Qui porte la couronne ?')
    expect(screen.getByTestId('vote-display-choices')).toHaveTextContent(
      'La reine Aliénor/Le chevalier noir'
    )
    expect(screen.getByTestId('web-display-question')).toHaveTextContent(
      'Votez sur votre téléphone'
    )
    expect(screen.getByTestId('web-display-question')).not.toHaveTextContent(/\d/)
  })

  it('goes from the question to the result screen of a choice', () => {
    const push = renderDisplay()
    push({ phase: 'web-question', text: 'Q ?', options: ['A', 'B'] })
    push({
      phase: 'choice',
      takeNumber: 1,
      bars: [
        { label: 'A', level: 1 },
        { label: 'B', level: 0.5 }
      ]
    })
    expect(screen.queryByTestId('web-display-question')).not.toBeInTheDocument()
    expect(screen.getByTestId('vote-display-kicker')).toHaveTextContent('Votre choix')
    expect(screen.getByTestId('vote-display-title')).toHaveTextContent('A')
  })
})
