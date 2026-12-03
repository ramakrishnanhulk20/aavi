// Feature: site-hero, Property 8: State copy totality and no default class
// Does not cover: the answer, which the answer model handles, or what a card draws under its text.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { NonAnswer } from '../src/client/types'
import { stateCopy } from '../src/ui/stateCopy'
import { CLIENT_STATE_NAMES, contextArb, nonAnswerArb, ROUTE_STATE_NAMES } from './helpers/stateArb'

const CLASS_VALUES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']

// The full list, typed here: nine route states (ten less the answer) and three made in the browser.
const EVERY_STATE: NonAnswer[] = [
  { state: 'more-than-one-address', choices: ['A', 'B'] },
  { state: 'confirm-address', choices: ['A'] },
  { state: 'not-covered' },
  { state: 'could-not-confirm-utility', utilities: [] },
  { state: 'address-not-found' },
  { state: 'no-exact-match' },
  { state: 'could-not-confirm-unique-match' },
  { state: 'source-unavailable' },
  { state: 'source-changed' },
  { state: 'refused', reason: 'too-many-requests', retryAfterSeconds: null },
  { state: 'offline' },
  { state: 'unreadable' },
]

function check(result: unknown) {
  expect(Object.keys(result as object).sort()).toEqual(['body', 'title'])
  const { title, body } = result as { title: unknown; body: unknown }
  expect(typeof title).toBe('string')
  expect(typeof body).toBe('string')
  expect((title as string).length).toBeGreaterThan(0)
  expect(JSON.stringify(result)).not.toContain('"class"')
  expect(CLASS_VALUES).not.toContain(title)
  expect(CLASS_VALUES).not.toContain(body)
}

describe('Feature: site-hero, Property 8: State copy totality and no default class', () => {
  it('lists every state name once', () => {
    expect(EVERY_STATE.map((s) => s.state).sort()).toEqual([...ROUTE_STATE_NAMES, ...CLIENT_STATE_NAMES].sort())
  })

  it.each(EVERY_STATE.map((s) => [s.state, s] as const))('%s gives exactly one title and one body, and no class', (_name, state) => {
    check(stateCopy(state, {}))
    check(stateCopy(state, { citiesCount: 10 }))
  })

  it('gives exactly one title and one body, and no class, for any state and context', () => {
    fc.assert(
      fc.property(nonAnswerArb, contextArb, (state, context) => {
        check(stateCopy(state, context))
      }),
      { numRuns: 400 },
    )
  })

  it('gives two different states two different titles, so no state falls through to another', () => {
    const titles = EVERY_STATE.map((s) => stateCopy(s, {}).title)
    expect(new Set(titles).size).toBe(titles.length)
  })
})
