import { describe, expect, it } from 'vitest'
import type { QuestionResult } from '../types/webVote'
import {
  OLDER_SERVICE,
  barLevels,
  choiceCount,
  formatChoices,
  formatCode,
  outcomeText,
  parseChoices,
  questionInput,
  questionProblem,
  questionScreen,
  refusalText,
  resultScreen,
  turnout,
  webScreenKey
} from './webVote'

const result = (over: Partial<QuestionResult> = {}): QuestionResult => ({
  id: 7,
  text: 'Qui porte la couronne ?',
  options: ['La reine', 'Le chevalier', 'Personne'],
  status: 'closed',
  counts: [6, 3, 0],
  votes: 9,
  outcome: { kind: 'winner', leaders: [0] },
  closedAt: '2026-12-29T20:00:00Z',
  ...over
})

describe('typing the choices of a question', () => {
  it('cuts at the slashes and at the line ends, and tidies each choice', () => {
    expect(parseChoices(' Oui /  Non  / Peut-être ')).toEqual(['Oui', 'Non', 'Peut-être'])
    expect(parseChoices('Oui\nNon\n')).toEqual(['Oui', 'Non'])
    expect(parseChoices('La   reine  Aliénor // ')).toEqual(['La reine Aliénor'])
    expect(parseChoices('')).toEqual([])
  })

  it('writes them back the way they are typed', () => {
    expect(formatChoices(['Oui', 'Non'])).toBe('Oui / Non')
    expect(parseChoices(formatChoices(['A', 'B', 'C']))).toEqual(['A', 'B', 'C'])
  })

  it('builds what the service expects', () => {
    expect(questionInput('  Le dragon   est-il épargné ? ', 'Oui / Non')).toEqual({
      text: 'Le dragon est-il épargné ?',
      options: ['Oui', 'Non']
    })
  })
})

describe('questionProblem', () => {
  const ok = { text: 'Question ?', options: ['A', 'B'] }

  it('accepts what the service accepts', () => {
    expect(questionProblem(ok)).toBeNull()
    expect(
      questionProblem({ text: 'x'.repeat(200), options: ['a', 'b', 'c', 'd', 'e', 'f'] })
    ).toBeNull()
    expect(questionProblem({ text: 'Q', options: ['é'.repeat(60), 'B'] })).toBeNull()
  })

  it('says what is wrong, in a sentence', () => {
    expect(questionProblem({ ...ok, text: '' })).toMatch(/question/i)
    expect(questionProblem({ ...ok, text: 'x'.repeat(201) })).toMatch(/200/)
    expect(questionProblem({ ...ok, options: ['A'] })).toMatch(/two choices/)
    expect(questionProblem({ ...ok, options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).toMatch(/6/)
    expect(questionProblem({ ...ok, options: ['A', 'x'.repeat(61)] })).toMatch(/60/)
    expect(questionProblem({ ...ok, options: ['Oui', 'oui'] })).toMatch(/twice/)
  })
})

describe('what the operator reads', () => {
  it('a code in two groups', () => {
    expect(formatCode('482715')).toBe('482 715')
    expect(formatCode('12')).toBe('12')
  })

  it('bars against the largest count', () => {
    expect(barLevels([6, 3, 0])).toEqual([1, 0.5, 0])
    expect(barLevels([0, 0])).toEqual([0, 0])
    expect(barLevels([])).toEqual([])
  })

  it('the share of the room that voted', () => {
    expect(turnout(63, 86)).toBe('73 %')
    expect(turnout(0, 10)).toBe('0 %')
    expect(turnout(3, 0)).toBe('')
  })

  it('the outcome: a choice, a shared choice, nobody, cancelled', () => {
    expect(outcomeText(result())).toBe('Choix : La reine')
    expect(outcomeText(result({ outcome: { kind: 'tie', leaders: [0, 1] } }))).toBe(
      'Choix partagé : La reine / Le chevalier'
    )
    expect(outcomeText(result({ outcome: { kind: 'none', leaders: [] }, votes: 0 }))).toBe(
      'Nobody voted'
    )
    expect(outcomeText(result({ status: 'cancelled', outcome: null }))).toBe('Cancelled')
  })

  it('counts choices', () => {
    expect(choiceCount(1)).toBe('1 choice')
    expect(choiceCount(3)).toBe('3 choices')
  })
})

describe('what goes to the audience screen', () => {
  it('a choice: the screen of the Applaudimètre, with proportions and no figure', () => {
    const screen = resultScreen(result())
    expect(screen).toEqual({
      phase: 'choice',
      takeNumber: 1,
      bars: [
        { label: 'La reine', level: 1 },
        { label: 'Le chevalier', level: 0.5 },
        { label: 'Personne', level: 0 }
      ]
    })
    // The vote is secret: no count leaves the operator's panel.
    expect(JSON.stringify(screen)).not.toMatch(/"(counts|votes)"/)
  })

  it('a shared choice names every leader', () => {
    const screen = resultScreen(
      result({ counts: [4, 4, 1], outcome: { kind: 'tie', leaders: [0, 1] } })
    )
    expect(screen).toMatchObject({ phase: 'shared', takeNumbers: [1, 2] })
  })

  it('nothing when there is nothing to announce', () => {
    expect(
      resultScreen(result({ counts: [0, 0, 0], votes: 0, outcome: { kind: 'none', leaders: [] } }))
    ).toBeNull()
    expect(resultScreen(result({ status: 'cancelled', outcome: null }))).toBeNull()
  })

  it('the open question, without its counts', () => {
    const screen = questionScreen({
      id: 3,
      text: 'Le dragon ?',
      options: ['Oui', 'Non'],
      counts: [5, 2],
      votes: 7
    })
    expect(screen).toEqual({ phase: 'web-question', text: 'Le dragon ?', options: ['Oui', 'Non'] })
  })

  it('a new screen has a new key, the same screen the same one', () => {
    const join = { phase: 'web-join', qr: null, host: 'vote.example', code: '482715' } as const
    expect(webScreenKey(join)).toBe(webScreenKey({ ...join, qr: 'data:image/png;base64,AA' }))
    expect(webScreenKey(join)).not.toBe(webScreenKey({ ...join, code: '111111' }))
    expect(webScreenKey({ phase: 'web-question', text: 'A ?', options: [] })).not.toBe(
      webScreenKey({ phase: 'web-question', text: 'B ?', options: [] })
    )
  })
})

describe('refusalText', () => {
  const refusal = (
    error: string,
    message = 'from the service'
  ): Parameters<typeof refusalText>[0] => ({ status: 409, ok: false, data: { error, message } })

  it('has its own sentence for what the operator can act on', () => {
    expect(refusalText(refusal('another_open'))).toMatch(/Close it first/)
    expect(refusalText(refusal('room_open'))).toMatch(/already open/)
    expect(refusalText(refusal('name_taken'))).toMatch(/already used/)
  })

  it('falls back on what the service said, then on the status', () => {
    expect(refusalText(refusal('bad_question', 'Give at least two options.'))).toBe(
      'Give at least two options.'
    )
    expect(refusalText({ status: 418, ok: false, data: null })).toBe('The service refused (418).')
  })

  it('tells a route the server does not have from something that is gone', () => {
    // The service's own 404 has a body: the thing asked for no longer exists.
    expect(refusalText(refusal('not_found'))).toMatch(/not there any more/)
    // A bare 404 comes from a server that has never heard of the route.
    expect(refusalText({ status: 404, ok: false, data: null })).toBe(OLDER_SERVICE)
  })
})
