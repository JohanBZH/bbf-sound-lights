import type { VoteDisplayState } from '../types/soundcheck'
import type {
  LiveQuestion,
  QuestionInput,
  QuestionResult,
  WebVoteAnswer,
  WebVoteDisplayState
} from '../types/webVote'

// What the panel knows about the web vote without asking the service: how a question is
// typed and checked, how a code is read, what a result looks like on the audience screen.

// The service's limits (polling-app/internal/vote). Checked here first so that the reason is
// shown next to the field; the service checks again, and its word is final.
export const QUESTION_TEXT_MAX = 200
export const OPTION_TEXT_MAX = 60
export const OPTIONS_MIN = 2
export const OPTIONS_MAX = 6
export const PROGRAMME_NAME_MAX = 80
export const PROGRAMME_QUESTIONS_MAX = 30
export const ROOM_LIMIT = { min: 10, max: 300, default: 150 } as const

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** "Oui / Non / Peut-être", or one choice per line: the choices, tidied, without empty ones. */
export function parseChoices(text: string): string[] {
  return text
    .split(/[\n/]/)
    .map(tidy)
    .filter((choice) => choice !== '')
}

/** The choices as they are typed back into the field: "Oui / Non". */
export function formatChoices(options: string[]): string {
  return options.join(' / ')
}

export function questionInput(text: string, choices: string): QuestionInput {
  return { text: tidy(text), options: parseChoices(choices) }
}

/** Why the service would refuse this question, or null when it would not. */
export function questionProblem({ text, options }: QuestionInput): string | null {
  if (text === '') return 'Type the question.'
  if ([...text].length > QUESTION_TEXT_MAX) {
    return `The question is longer than ${QUESTION_TEXT_MAX} characters.`
  }
  if (options.length < OPTIONS_MIN) return 'Give at least two choices, separated by /'
  if (options.length > OPTIONS_MAX) return `No more than ${OPTIONS_MAX} choices.`
  const long = options.find((option) => [...option].length > OPTION_TEXT_MAX)
  if (long !== undefined) return `"${long}" is longer than ${OPTION_TEXT_MAX} characters.`
  const seen = new Set<string>()
  for (const option of options) {
    const key = option.toLocaleLowerCase()
    if (seen.has(key)) return `"${option}" is there twice.`
    seen.add(key)
  }
  return null
}

/** "482 715": a six-digit code is read in two groups. */
export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
}

/** How full a bar is, from 0 to 1: the count against the largest count. */
export function barLevels(counts: number[]): number[] {
  const most = Math.max(0, ...counts)
  return counts.map((count) => (most === 0 ? 0 : count / most))
}

/** "73 %": the share of the phones in the room that voted. Empty when the room is empty. */
export function turnout(votes: number, participants: number): string {
  if (participants <= 0) return ''
  return `${Math.round((votes / participants) * 100)} %`
}

/**
 * The operator's sentence for a result: "Choix : La reine", "Choix partagé : A / B",
 * "Nobody voted", "Cancelled".
 */
export function outcomeText(result: QuestionResult): string {
  if (result.status === 'cancelled' || result.outcome === null) return 'Cancelled'
  const names = result.outcome.leaders.map((index) => result.options[index] ?? '?')
  if (result.outcome.kind === 'winner') return `Choix : ${names[0]}`
  if (result.outcome.kind === 'tie') return `Choix partagé : ${names.join(' / ')}`
  return 'Nobody voted'
}

/**
 * A closed question as the audience screen shows it: the same two screens as the
 * Applaudimètre ("Votre choix", "Le choix est partagé"), with one bar per choice. The bars
 * carry proportions and no figure: the vote is secret, and how many voted for what stays with
 * the admin and the MC. null when there is nothing to show (cancelled, or nobody voted).
 */
export function resultScreen(result: QuestionResult): VoteDisplayState | null {
  if (result.status !== 'closed' || result.outcome === null) return null
  const levels = barLevels(result.counts)
  const bars = result.options.map((label, index) => ({ label, level: levels[index] ?? 0 }))
  const leaders = result.outcome.leaders.map((index) => index + 1)
  if (result.outcome.kind === 'winner' && leaders.length === 1) {
    return { phase: 'choice', takeNumber: leaders[0], bars }
  }
  if (result.outcome.kind === 'tie' && leaders.length > 1) {
    return { phase: 'shared', takeNumbers: leaders, bars }
  }
  return null
}

/** The open question as the audience screen shows it: the question and its choices. */
export function questionScreen(question: LiveQuestion): WebVoteDisplayState {
  return { phase: 'web-question', text: question.text, options: question.options }
}

/** Changes when what the audience screen shows changes, so that the new screen fades in. */
export function webScreenKey(state: WebVoteDisplayState): string {
  return state.phase === 'web-join' ? `web-join-${state.code}` : `web-question-${state.text}`
}

/** "3 choices". */
export const choiceCount = (count: number): string => `${count} choice${count === 1 ? '' : 's'}`

/** The sentence for a refusal of the service, in the operator's words. */
export function refusalText(answer: WebVoteAnswer): string {
  const { error, message } = (answer.data ?? {}) as { error?: unknown; message?: unknown }
  switch (error) {
    case 'no_room':
      return 'No room is open.'
    case 'room_open':
      return 'A room is already open.'
    case 'another_open':
      return 'Another question is on the phones. Close it first.'
    case 'not_open':
      return 'This question is not open any more.'
    case 'not_allowed':
      return 'This question is no longer in the waiting list.'
    case 'not_found':
      return 'It is not there any more: somebody else changed it.'
    case 'stale_order':
      return 'The waiting list changed meanwhile. The order shown is the new one.'
    case 'name_taken':
      return 'This name is already used.'
    case 'too_many_programmes':
      return 'The service holds as many programmes as it accepts. Delete one first.'
    case 'forbidden':
      return 'This account may not do that.'
    case 'not_signed_in':
      return 'The session has ended. Sign in again.'
    case 'too_many':
      return 'Too many requests. Wait a moment.'
  }
  if (typeof message === 'string' && message !== '') return message
  // The service always says why, in a body of its own. A bare 404 is not its refusal: it is
  // the web server saying it has no such route, so it runs a version older than this app.
  if (answer.status === 404 || answer.status === 405) return OLDER_SERVICE
  return `The service refused (${answer.status}).`
}

export const OLDER_SERVICE =
  'The server runs an older version of the vote service, which does not have this function. Deploy the current version.'
