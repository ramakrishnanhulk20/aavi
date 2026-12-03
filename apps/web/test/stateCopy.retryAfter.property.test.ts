// Feature: site-hero, Property 9: Retry-after wording
// Does not cover: how the seconds are read from the header (Property 11).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { stateCopy } from '../src/ui/stateCopy'
import { retryAfterArb } from './helpers/stateArb'

// Keyed only on whether the seconds are null. One second is written in the singular.
function reference(seconds: number | null): string {
  if (seconds === null) return 'Wait a minute and try again.'
  return `Wait about ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and try again.`
}

describe('Feature: site-hero, Property 9: Retry-after wording', () => {
  it('names the seconds when the server gave them, and a minute when it did not', () => {
    fc.assert(
      fc.property(fc.oneof(retryAfterArb, fc.constantFrom(1, 2, 59, 60)), (seconds) => {
        const copy = stateCopy({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: seconds }, {})
        expect(copy).toEqual({ title: 'Too many lookups from your connection.', body: reference(seconds) })
      }),
      { numRuns: 300 },
    )
  })
})
