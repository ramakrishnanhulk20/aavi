// Does not cover: the page, the real clock, or how any screen looks. The reducer holds no timer and no
// DOM, so the 2 second wait is tested by feeding it elapsed actions with the milliseconds typed here.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { AnswerBody, LookupOutcome, NonAnswer } from '../src/client/types'
import {
  EMPTY_NOTE,
  STATUS_DELAY_MS,
  STATUS_LINE,
  buttonText,
  homeReducer,
  inFlight,
  initialHomeState,
  isBusy,
  type HomeAction,
  type HomeState,
  type LookupRequest,
} from '../src/ui/homeState'
import { readLiveByName, type SavedReply } from './helpers/liveFixtures'

function addressOf(reply: SavedReply): string {
  const address = reply.request.address
  if (address === undefined) throw new Error(`saved reply ${reply.name} has no address`)
  return address
}

function choicesOf(reply: SavedReply): string[] {
  return (reply.body as { choices: string[] }).choices
}

const confirmReply = readLiveByName('stlouis-cityhall')
const manyReply = readLiveByName('more-than-one-philadelphia-carpenter')
const answerReply = readLiveByName('split-akron-cityhall')
const notFoundReply = readLiveByName('notfound-detroit')

const CONFIRM_ADDRESS = addressOf(confirmReply)
const MANY_ADDRESS = addressOf(manyReply)
const ANSWER_ADDRESS = addressOf(answerReply)
const NOT_FOUND_ADDRESS = addressOf(notFoundReply)

const CONFIRM = confirmReply.body as NonAnswer
const MANY = manyReply.body as NonAnswer
const NOT_FOUND = notFoundReply.body as NonAnswer
const ANSWER = answerReply.body as AnswerBody

const CONFIRM_CHOICES = choicesOf(confirmReply)
const MANY_CHOICES = choicesOf(manyReply)

const REQUEST_ONE: LookupRequest = { id: 1, address: CONFIRM_ADDRESS }

const idle: HomeState = { input: '', emptyNote: false, screen: { kind: 'idle' }, nextId: 1 }

const running: HomeState = {
  input: CONFIRM_ADDRESS,
  emptyNote: false,
  screen: { kind: 'running', request: REQUEST_ONE, showStatus: false },
  nextId: 2,
}

const runningShown: HomeState = {
  input: CONFIRM_ADDRESS,
  emptyNote: false,
  screen: { kind: 'running', request: REQUEST_ONE, showStatus: true },
  nextId: 2,
}

const answered: HomeState = {
  input: ANSWER_ADDRESS,
  emptyNote: false,
  screen: { kind: 'answer', answer: ANSWER, request: { id: 1, address: ANSWER_ADDRESS } },
  nextId: 2,
}

const confirming: HomeState = {
  input: CONFIRM_ADDRESS,
  emptyNote: false,
  screen: { kind: 'non-answer', state: CONFIRM, request: REQUEST_ONE },
  nextId: 2,
}

const choosing: HomeState = {
  input: MANY_ADDRESS,
  emptyNote: false,
  screen: { kind: 'non-answer', state: MANY, request: { id: 1, address: MANY_ADDRESS } },
  nextId: 2,
}

const notFound: HomeState = {
  input: NOT_FOUND_ADDRESS,
  emptyNote: false,
  screen: { kind: 'non-answer', state: NOT_FOUND, request: { id: 1, address: NOT_FOUND_ADDRESS } },
  nextId: 2,
}

const NON_ANSWER_OUTCOMES: [string, NonAnswer][] = [
  ['a confirm-address reply', CONFIRM],
  ['a more-than-one-address reply', MANY],
  ['an address-not-found reply', NOT_FOUND],
  ['a refused reply', { state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 }],
  ['an offline reply', { state: 'offline' }],
  ['an unreadable reply', { state: 'unreadable' }],
  ['a lab reply with no saved file', { state: 'lab-no-saved-reply' }],
]

describe('the saved replies the tests stand on', () => {
  it('are the four states the tests claim', () => {
    expect((CONFIRM as { state: string }).state).toBe('confirm-address')
    expect(CONFIRM_CHOICES).toHaveLength(1)
    expect((MANY as { state: string }).state).toBe('more-than-one-address')
    expect(MANY_CHOICES).toHaveLength(2)
    expect(ANSWER.state).toBe('answer')
    expect((NOT_FOUND as { state: string }).state).toBe('address-not-found')
  })
})

describe('the constants', () => {
  it('are the wait and the two lines of copy', () => {
    expect(STATUS_DELAY_MS).toBe(2000)
    expect(EMPTY_NOTE).toBe('Type a street address first.')
    expect(STATUS_LINE).toBe(
      "Finding your address with the US Census, then reading your utility's record. This can take up to 30 seconds.",
    )
  })

  it('start the form empty on the idle screen', () => {
    expect(initialHomeState).toStrictEqual({ input: '', emptyNote: false, screen: { kind: 'idle' }, nextId: 1 })
  })
})

describe('typing', () => {
  it('sets the input on the idle screen', () => {
    expect(homeReducer(idle, { type: 'input', value: 'abc' })).toStrictEqual({
      input: 'abc',
      emptyNote: false,
      screen: { kind: 'idle' },
      nextId: 1,
    })
  })

  it('clears the empty note', () => {
    const noted: HomeState = { ...idle, emptyNote: true }
    expect(homeReducer(noted, { type: 'input', value: 'a' })).toStrictEqual({ ...idle, input: 'a', emptyNote: false })
  })

  it('sets the input on the running screen and leaves the request alone', () => {
    expect(homeReducer(running, { type: 'input', value: 'abc' })).toStrictEqual({
      input: 'abc',
      emptyNote: false,
      screen: { kind: 'running', request: { id: 1, address: CONFIRM_ADDRESS }, showStatus: false },
      nextId: 2,
    })
  })

  it('sets the input on the answer screen', () => {
    expect(homeReducer(answered, { type: 'input', value: 'abc' })).toStrictEqual({ ...answered, input: 'abc' })
  })

  it('sets the input on a non-answer screen', () => {
    expect(homeReducer(confirming, { type: 'input', value: 'abc' })).toStrictEqual({ ...confirming, input: 'abc' })
  })
})

describe('submitting', () => {
  it('shows the empty note and starts nothing when the input is empty', () => {
    const next = homeReducer(idle, { type: 'submit' })
    expect(next).toStrictEqual({ input: '', emptyNote: true, screen: { kind: 'idle' }, nextId: 1 })
    expect(inFlight(next)).toBeNull()
  })

  it.each(['   ', '\t', ' \n \t '])('shows the empty note for the blank input %j and keeps it as typed', (blank) => {
    const next = homeReducer({ ...idle, input: blank }, { type: 'submit' })
    expect(next).toStrictEqual({ input: blank, emptyNote: true, screen: { kind: 'idle' }, nextId: 1 })
  })

  it('leaves the screen alone on a blank submit from an answer', () => {
    const next = homeReducer({ ...answered, input: '  ' }, { type: 'submit' })
    expect(next).toStrictEqual({ ...answered, input: '  ', emptyNote: true })
    expect(next.screen).toBe(answered.screen)
  })

  it('leaves the screen alone on a blank submit from a non-answer', () => {
    const next = homeReducer({ ...notFound, input: '' }, { type: 'submit' })
    expect(next).toStrictEqual({ ...notFound, input: '', emptyNote: true })
    expect(next.screen).toBe(notFound.screen)
  })

  it('starts a request with the trimmed address and no confirm key', () => {
    const next = homeReducer({ ...idle, input: `  ${CONFIRM_ADDRESS} \t` }, { type: 'submit' })
    expect(next).toStrictEqual({
      input: `  ${CONFIRM_ADDRESS} \t`,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 1, address: CONFIRM_ADDRESS }, showStatus: false },
      nextId: 2,
    })
    expect('confirm' in (inFlight(next) as LookupRequest)).toBe(false)
  })

  it('clears the empty note when it starts a request', () => {
    const noted: HomeState = { ...idle, input: CONFIRM_ADDRESS, emptyNote: true }
    expect(homeReducer(noted, { type: 'submit' })).toStrictEqual({ ...running, emptyNote: false })
  })

  it('starts a new request from an answer, with the next id', () => {
    const next = homeReducer({ ...answered, input: MANY_ADDRESS, nextId: 5 }, { type: 'submit' })
    expect(next).toStrictEqual({
      input: MANY_ADDRESS,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 5, address: MANY_ADDRESS }, showStatus: false },
      nextId: 6,
    })
  })

  it('starts a new request from a non-answer, with the next id', () => {
    const next = homeReducer({ ...notFound, input: CONFIRM_ADDRESS, nextId: 3 }, { type: 'submit' })
    expect(next).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 3, address: CONFIRM_ADDRESS }, showStatus: false },
      nextId: 4,
    })
  })

  it('returns the same object when a request is already running', () => {
    expect(homeReducer(running, { type: 'submit' })).toBe(running)
    expect(homeReducer(runningShown, { type: 'submit' })).toBe(runningShown)
  })

  it('returns the same object when the running input is blank', () => {
    const blank: HomeState = { ...running, input: '   ' }
    expect(homeReducer(blank, { type: 'submit' })).toBe(blank)
  })

  it('never sends a second lookup when submit is pressed twice', () => {
    const first = homeReducer({ ...idle, input: CONFIRM_ADDRESS }, { type: 'submit' })
    const second = homeReducer(first, { type: 'submit' })
    expect(second).toBe(first)
    expect(second.nextId).toBe(2)
    expect(inFlight(second)).toStrictEqual({ id: 1, address: CONFIRM_ADDRESS })
  })
})

describe('choosing an example address', () => {
  it('puts the address in the box and starts a request from the idle screen', () => {
    expect(homeReducer(idle, { type: 'chip', address: MANY_ADDRESS })).toStrictEqual({
      input: MANY_ADDRESS,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 1, address: MANY_ADDRESS }, showStatus: false },
      nextId: 2,
    })
  })

  it('replaces what was typed', () => {
    const typed: HomeState = { ...idle, input: CONFIRM_ADDRESS }
    expect(homeReducer(typed, { type: 'chip', address: MANY_ADDRESS }).input).toBe(MANY_ADDRESS)
  })

  it('starts a request from an answer and from a non-answer', () => {
    expect(homeReducer(answered, { type: 'chip', address: MANY_ADDRESS })).toStrictEqual({
      input: MANY_ADDRESS,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 2, address: MANY_ADDRESS }, showStatus: false },
      nextId: 3,
    })
    expect(homeReducer(confirming, { type: 'chip', address: ANSWER_ADDRESS })).toStrictEqual({
      input: ANSWER_ADDRESS,
      emptyNote: false,
      screen: { kind: 'running', request: { id: 2, address: ANSWER_ADDRESS }, showStatus: false },
      nextId: 3,
    })
  })

  it('returns the same object while a request is running', () => {
    expect(homeReducer(running, { type: 'chip', address: MANY_ADDRESS })).toBe(running)
    expect(homeReducer(runningShown, { type: 'chip', address: MANY_ADDRESS })).toBe(runningShown)
  })

  it('trims the address it sends but keeps the box as the chip gave it', () => {
    const next = homeReducer(idle, { type: 'chip', address: ` ${MANY_ADDRESS} ` })
    expect(next.input).toBe(` ${MANY_ADDRESS} `)
    expect(inFlight(next)).toStrictEqual({ id: 1, address: MANY_ADDRESS })
  })

  it('behaves like an empty submit when the chip address is blank', () => {
    const next = homeReducer({ ...idle, input: CONFIRM_ADDRESS }, { type: 'chip', address: '  ' })
    expect(next).toStrictEqual({ input: '  ', emptyNote: true, screen: { kind: 'idle' }, nextId: 1 })
  })
})

describe('picking one of the addresses the Census offered', () => {
  it('posts the one address of a confirm-address reply with the first request address', () => {
    const choice = CONFIRM_CHOICES[0] as string
    expect(homeReducer(confirming, { type: 'choose', choice })).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: {
        kind: 'running',
        request: { id: 2, address: CONFIRM_ADDRESS, confirm: choice },
        showStatus: false,
      },
      nextId: 3,
    })
  })

  it.each([0, 1])('posts the exact text of choice %i of a more-than-one-address reply', (index) => {
    const choice = MANY_CHOICES[index] as string
    expect(homeReducer(choosing, { type: 'choose', choice })).toStrictEqual({
      input: MANY_ADDRESS,
      emptyNote: false,
      screen: {
        kind: 'running',
        request: { id: 2, address: MANY_ADDRESS, confirm: choice },
        showStatus: false,
      },
      nextId: 3,
    })
  })

  it('keeps the box as typed and posts the address of the first request, not the box', () => {
    const typed: HomeState = { ...choosing, input: 'what the person typed' }
    const next = homeReducer(typed, { type: 'choose', choice: MANY_CHOICES[1] as string })
    expect(next.input).toBe('what the person typed')
    expect(inFlight(next)).toStrictEqual({ id: 2, address: MANY_ADDRESS, confirm: MANY_CHOICES[1] })
  })

  it('keeps the address of the first request when that request already carried a choice', () => {
    const again: HomeState = {
      ...choosing,
      screen: {
        kind: 'non-answer',
        state: MANY,
        request: { id: 4, address: MANY_ADDRESS, confirm: MANY_CHOICES[0] as string },
      },
      nextId: 5,
    }
    const next = homeReducer(again, { type: 'choose', choice: MANY_CHOICES[1] as string })
    expect(inFlight(next)).toStrictEqual({ id: 5, address: MANY_ADDRESS, confirm: MANY_CHOICES[1] })
    expect(next.nextId).toBe(6)
  })

  it('clears the empty note', () => {
    const noted: HomeState = { ...choosing, emptyNote: true }
    expect(homeReducer(noted, { type: 'choose', choice: MANY_CHOICES[0] as string }).emptyNote).toBe(false)
  })

  it('ignores a choice that is not in the list', () => {
    expect(homeReducer(choosing, { type: 'choose', choice: 'not one of the choices' })).toBe(choosing)
    expect(homeReducer(confirming, { type: 'choose', choice: '' })).toBe(confirming)
  })

  it('ignores a choice that differs from a listed one in letter case or spacing', () => {
    const listed = MANY_CHOICES[0] as string
    expect(homeReducer(choosing, { type: 'choose', choice: listed.toLowerCase() })).toBe(choosing)
    expect(homeReducer(choosing, { type: 'choose', choice: ` ${listed}` })).toBe(choosing)
  })

  it('ignores a choice that belongs to a different reply', () => {
    expect(homeReducer(choosing, { type: 'choose', choice: CONFIRM_CHOICES[0] as string })).toBe(choosing)
  })

  it('ignores a choice on every screen that offers none', () => {
    const choice = MANY_CHOICES[0] as string
    expect(homeReducer(idle, { type: 'choose', choice })).toBe(idle)
    expect(homeReducer(answered, { type: 'choose', choice })).toBe(answered)
    expect(homeReducer(notFound, { type: 'choose', choice })).toBe(notFound)
  })

  it('returns the same object while a request is running, even for a listed choice', () => {
    const choice = CONFIRM_CHOICES[0] as string
    expect(homeReducer(running, { type: 'choose', choice })).toBe(running)
    expect(homeReducer(runningShown, { type: 'choose', choice })).toBe(runningShown)
  })
})

describe('the status line', () => {
  it('turns on at exactly 2000 ms for the running request', () => {
    expect(homeReducer(running, { type: 'elapsed', id: 1, ms: 2000 })).toStrictEqual(runningShown)
  })

  it('turns on at a later time too', () => {
    expect(homeReducer(running, { type: 'elapsed', id: 1, ms: 9000 })).toStrictEqual(runningShown)
  })

  it('stays off at 1999 ms and at 0 ms', () => {
    expect(homeReducer(running, { type: 'elapsed', id: 1, ms: 1999 })).toBe(running)
    expect(homeReducer(running, { type: 'elapsed', id: 1, ms: 0 })).toBe(running)
  })

  it('ignores a clock report for another request', () => {
    expect(homeReducer(running, { type: 'elapsed', id: 0, ms: 2000 })).toBe(running)
    expect(homeReducer(running, { type: 'elapsed', id: 2, ms: 2000 })).toBe(running)
  })

  it('returns the same object when the line is already showing', () => {
    expect(homeReducer(runningShown, { type: 'elapsed', id: 1, ms: 5000 })).toBe(runningShown)
  })

  it.each([
    ['idle', idle],
    ['answer', answered],
    ['non-answer', confirming],
  ])('returns the same object on the %s screen', (_name, state) => {
    expect(homeReducer(state, { type: 'elapsed', id: 1, ms: 5000 })).toBe(state)
  })
})

describe('the reply', () => {
  it('turns the running screen into an answer, with the request that asked', () => {
    const next = homeReducer(running, { type: 'reply', id: 1, outcome: ANSWER })
    expect(next).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: { kind: 'answer', answer: ANSWER, request: { id: 1, address: CONFIRM_ADDRESS } },
      nextId: 2,
    })
  })

  it.each(NON_ANSWER_OUTCOMES)('turns the running screen into a non-answer for %s', (_name, outcome) => {
    const next = homeReducer(running, { type: 'reply', id: 1, outcome })
    expect(next).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: { kind: 'non-answer', state: outcome, request: { id: 1, address: CONFIRM_ADDRESS } },
      nextId: 2,
    })
  })

  it('works the same once the status line is showing', () => {
    const next = homeReducer(runningShown, { type: 'reply', id: 1, outcome: NOT_FOUND })
    expect(next.screen).toStrictEqual({
      kind: 'non-answer',
      state: NOT_FOUND,
      request: { id: 1, address: CONFIRM_ADDRESS },
    })
  })

  it('keeps the confirm text on the request that carried it', () => {
    const confirmed: HomeState = {
      ...running,
      screen: {
        kind: 'running',
        request: { id: 2, address: CONFIRM_ADDRESS, confirm: CONFIRM_CHOICES[0] as string },
        showStatus: false,
      },
      nextId: 3,
    }
    const next = homeReducer(confirmed, { type: 'reply', id: 2, outcome: ANSWER })
    expect(next.screen).toStrictEqual({
      kind: 'answer',
      answer: ANSWER,
      request: { id: 2, address: CONFIRM_ADDRESS, confirm: CONFIRM_CHOICES[0] },
    })
  })

  it('ignores a reply with an old id', () => {
    const later: HomeState = {
      ...running,
      screen: { kind: 'running', request: { id: 2, address: CONFIRM_ADDRESS }, showStatus: false },
      nextId: 3,
    }
    expect(homeReducer(later, { type: 'reply', id: 1, outcome: ANSWER })).toBe(later)
    expect(homeReducer(later, { type: 'reply', id: 0, outcome: ANSWER })).toBe(later)
  })

  it('ignores a reply with an id that has not been handed out', () => {
    expect(homeReducer(running, { type: 'reply', id: 2, outcome: ANSWER })).toBe(running)
  })

  it.each([
    ['idle', idle],
    ['answer', answered],
    ['non-answer', confirming],
  ])('returns the same object on the %s screen', (_name, state) => {
    expect(homeReducer(state, { type: 'reply', id: 1, outcome: ANSWER })).toBe(state)
  })
})

describe('a whole lookup with a confirmation', () => {
  it('ignores the first request once the second has started, and answers the second', () => {
    const choice = CONFIRM_CHOICES[0] as string

    const sent = homeReducer({ ...idle, input: CONFIRM_ADDRESS }, { type: 'submit' })
    expect(sent).toStrictEqual(running)

    const asked = homeReducer(sent, { type: 'reply', id: 1, outcome: CONFIRM })
    expect(asked).toStrictEqual(confirming)

    const confirmed = homeReducer(asked, { type: 'choose', choice })
    expect(confirmed).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: {
        kind: 'running',
        request: { id: 2, address: CONFIRM_ADDRESS, confirm: choice },
        showStatus: false,
      },
      nextId: 3,
    })

    expect(homeReducer(confirmed, { type: 'reply', id: 1, outcome: NOT_FOUND })).toBe(confirmed)
    expect(homeReducer(confirmed, { type: 'elapsed', id: 1, ms: 2000 })).toBe(confirmed)

    const slow = homeReducer(confirmed, { type: 'elapsed', id: 2, ms: 2000 })
    expect(slow.screen).toStrictEqual({
      kind: 'running',
      request: { id: 2, address: CONFIRM_ADDRESS, confirm: choice },
      showStatus: true,
    })

    expect(homeReducer(slow, { type: 'reply', id: 2, outcome: ANSWER })).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: {
        kind: 'answer',
        answer: ANSWER,
        request: { id: 2, address: CONFIRM_ADDRESS, confirm: choice },
      },
      nextId: 3,
    })
  })
})

describe('going back', () => {
  it('reset leaves an answer and keeps the input', () => {
    expect(homeReducer(answered, { type: 'reset' })).toStrictEqual({
      input: ANSWER_ADDRESS,
      emptyNote: false,
      screen: { kind: 'idle' },
      nextId: 2,
    })
  })

  it('reset leaves a non-answer and keeps the input', () => {
    expect(homeReducer(notFound, { type: 'reset' })).toStrictEqual({
      input: NOT_FOUND_ADDRESS,
      emptyNote: false,
      screen: { kind: 'idle' },
      nextId: 2,
    })
  })

  it('reset returns the same object on the idle and running screens', () => {
    expect(homeReducer(idle, { type: 'reset' })).toBe(idle)
    expect(homeReducer(running, { type: 'reset' })).toBe(running)
    expect(homeReducer(runningShown, { type: 'reset' })).toBe(runningShown)
  })

  it('fix leaves a non-answer and keeps the input', () => {
    expect(homeReducer(confirming, { type: 'fix' })).toStrictEqual({
      input: CONFIRM_ADDRESS,
      emptyNote: false,
      screen: { kind: 'idle' },
      nextId: 2,
    })
    expect(homeReducer(choosing, { type: 'fix' })).toStrictEqual({
      input: MANY_ADDRESS,
      emptyNote: false,
      screen: { kind: 'idle' },
      nextId: 2,
    })
  })

  it('fix returns the same object on every other screen', () => {
    expect(homeReducer(idle, { type: 'fix' })).toBe(idle)
    expect(homeReducer(running, { type: 'fix' })).toBe(running)
    expect(homeReducer(answered, { type: 'fix' })).toBe(answered)
  })

  it('does not hand out an old id after going back and looking up again', () => {
    const back = homeReducer(confirming, { type: 'fix' })
    const again = homeReducer(back, { type: 'submit' })
    expect(inFlight(again)).toStrictEqual({ id: 2, address: CONFIRM_ADDRESS })
    expect(homeReducer(again, { type: 'reply', id: 1, outcome: ANSWER })).toBe(again)
  })
})

describe('what the form reads off the state', () => {
  it('reports no request and a ready button on the idle screen', () => {
    expect(inFlight(idle)).toBeNull()
    expect(isBusy(idle)).toBe(false)
    expect(buttonText(idle)).toBe('Look it up')
  })

  it('reports the request and a busy button while running, with or without the status line', () => {
    for (const state of [running, runningShown]) {
      expect(inFlight(state)).toBe(REQUEST_ONE)
      expect(isBusy(state)).toBe(true)
      expect(buttonText(state)).toBe('Looking up')
    }
  })

  it('reports no request and a ready button on an answer and on a non-answer', () => {
    for (const state of [answered, confirming, notFound]) {
      expect(inFlight(state)).toBeNull()
      expect(isBusy(state)).toBe(false)
      expect(buttonText(state)).toBe('Look it up')
    }
  })
})

type Target = 'running' | 'stale' | 'ahead'

type Step =
  | { kind: 'input'; value: string }
  | { kind: 'submit' }
  | { kind: 'chip'; address: string }
  | { kind: 'choose'; valid: boolean; pick: number }
  | { kind: 'elapsed'; target: Target; ms: number }
  | { kind: 'reply'; target: Target; outcome: number }
  | { kind: 'reset' }
  | { kind: 'fix' }

const TEXTS = ['', '   ', CONFIRM_ADDRESS, MANY_ADDRESS, ANSWER_ADDRESS, `  ${NOT_FOUND_ADDRESS}  `]

const OUTCOMES: LookupOutcome[] = [CONFIRM, MANY, ANSWER, NOT_FOUND, { state: 'offline' }]

const targetArb = fc.constantFrom<Target>('running', 'running', 'running', 'stale', 'ahead')

const msArb = fc.oneof(fc.constantFrom(0, 1999, 2000, 2001), fc.integer({ min: 0, max: 60_000 }))

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('input' as const), value: fc.constantFrom(...TEXTS) }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('submit' as const) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('chip' as const), address: fc.constantFrom(...TEXTS) }) },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant('choose' as const), valid: fc.boolean(), pick: fc.nat(5) }),
  },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('elapsed' as const), target: targetArb, ms: msArb }) },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant('reply' as const),
      target: targetArb,
      outcome: fc.nat(OUTCOMES.length - 1),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('reset' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('fix' as const) }) },
)

// The id a generated clock report or reply points at, worked out from the state it will meet.
function idFor(target: Target, state: HomeState): number {
  const latest = state.screen.kind === 'running' ? state.screen.request.id : state.nextId - 1
  if (target === 'running') return latest
  if (target === 'stale') return latest - 1
  return state.nextId + 1
}

function offeredChoices(state: HomeState): string[] {
  if (state.screen.kind !== 'non-answer') return []
  const shown = state.screen.state
  if (shown.state === 'confirm-address' || shown.state === 'more-than-one-address') return shown.choices
  return []
}

function toAction(step: Step, state: HomeState): HomeAction {
  switch (step.kind) {
    case 'input':
      return { type: 'input', value: step.value }
    case 'submit':
      return { type: 'submit' }
    case 'chip':
      return { type: 'chip', address: step.address }
    case 'choose': {
      const offered = offeredChoices(state)
      const choice = step.valid && offered.length > 0 ? (offered[step.pick % offered.length] as string) : 'not one of the choices'
      return { type: 'choose', choice }
    }
    case 'elapsed':
      return { type: 'elapsed', id: idFor(step.target, state), ms: step.ms }
    case 'reply':
      return { type: 'reply', id: idFor(step.target, state), outcome: OUTCOMES[step.outcome] as LookupOutcome }
    case 'reset':
      return { type: 'reset' }
    case 'fix':
      return { type: 'fix' }
  }
}

function runningRequest(state: HomeState): LookupRequest | null {
  return state.screen.kind === 'running' ? state.screen.request : null
}

describe('any sequence of actions', () => {
  it('never has two requests in flight, hands out ids one at a time, and ignores stale replies', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 20, maxLength: 100 }), (steps) => {
        let state = initialHomeState
        const startedIds: number[] = []

        for (const step of steps) {
          const before = state
          const snapshot = structuredClone(before)
          const action = toAction(step, before)
          const after = homeReducer(before, action)

          expect(before).toStrictEqual(snapshot)

          const wasRunning = runningRequest(before)
          const nowRunning = runningRequest(after)

          if (wasRunning !== null) {
            if (action.type === 'submit' || action.type === 'chip' || action.type === 'choose') {
              expect(after).toBe(before)
            }
            expect(after.nextId).toBe(before.nextId)
          }

          if (action.type === 'reply' && action.id !== wasRunning?.id) {
            expect(after).toBe(before)
          }

          if (nowRunning !== null && nowRunning.id !== wasRunning?.id) {
            expect(wasRunning).toBeNull()
            expect(nowRunning.id).toBe(before.nextId)
            expect(after.nextId).toBe(before.nextId + 1)
            startedIds.push(nowRunning.id)
          } else {
            expect(after.nextId).toBe(before.nextId)
          }

          expect(inFlight(after)).toBe(nowRunning)
          expect(isBusy(after)).toBe(nowRunning !== null)
          state = after
        }

        expect(startedIds).toStrictEqual(startedIds.map((_id, index) => index + 1))
      }),
      { numRuns: 300 },
    )
  })
})
