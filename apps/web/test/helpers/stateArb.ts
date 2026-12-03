// A fast-check generator for every state that is not an answer. It builds input shapes only and calls
// no product code. Reply text uses the same small alphabet as answerArb, for the same reason.
import fc from 'fast-check'
import type { NonAnswer } from '../../src/client/types'
import { replyTextArb } from './answerArb'

// The ten route states other than the answer.
export const ROUTE_STATE_NAMES = [
  'more-than-one-address',
  'confirm-address',
  'not-covered',
  'could-not-confirm-utility',
  'address-not-found',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
  'source-changed',
] as const

// The three states made in the browser.
export const CLIENT_STATE_NAMES = ['refused', 'offline', 'unreadable'] as const

export const REFUSAL_REASONS = [
  'too-many-requests',
  'method',
  'cross-site',
  'origin',
  'content-type',
  'too-large',
  'bad-body',
  'bad-query',
  'bad-source',
  'no-client',
] as const

const choicesArb = fc.array(replyTextArb, { minLength: 1, maxLength: 10 })
export const retryAfterArb: fc.Arbitrary<number | null> = fc.option(fc.integer({ min: 1, max: 999_999_999 }), { nil: null })

export const nonAnswerArb: fc.Arbitrary<NonAnswer> = fc.oneof(
  choicesArb.map((choices): NonAnswer => ({ state: 'more-than-one-address', choices })),
  choicesArb.map((choices): NonAnswer => ({ state: 'more-than-one-address', choices, choicesCut: true })),
  replyTextArb.map((choice): NonAnswer => ({ state: 'confirm-address', choices: [choice] })),
  fc.constant<NonAnswer>({ state: 'not-covered' }),
  fc
    .array(fc.record({ id: replyTextArb, name: replyTextArb }), { minLength: 1, maxLength: 3 })
    .map((waterSystems): NonAnswer => ({ state: 'not-covered', waterSystems })),
  fc
    .array(fc.record({ name: replyTextArb, publisherPage: fc.constantFrom('', 'https://example.org/lead') }), { maxLength: 10 })
    .map((utilities): NonAnswer => ({ state: 'could-not-confirm-utility', utilities })),
  fc.constantFrom<NonAnswer>(
    { state: 'address-not-found' },
    { state: 'no-exact-match' },
    { state: 'could-not-confirm-unique-match' },
    { state: 'source-unavailable' },
    { state: 'source-changed' },
    { state: 'offline' },
    { state: 'unreadable' },
  ),
  fc
    .tuple(fc.oneof(fc.constantFrom<string>(...REFUSAL_REASONS), fc.string()), retryAfterArb)
    .map(([reason, retryAfterSeconds]): NonAnswer => ({ state: 'refused', reason, retryAfterSeconds })),
)

export const contextArb = fc.oneof(
  fc.constant({}),
  fc.record({ citiesCount: fc.integer({ min: 0, max: 60 }) }),
)
