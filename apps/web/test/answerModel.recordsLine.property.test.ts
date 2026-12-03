// Feature: site-hero, Property 5: Records line threshold
// Does not cover: which record the engine picked as the most serious one. That is the engine's work.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb } from './helpers/answerArb'

describe('Feature: site-hero, Property 5: Records line threshold', () => {
  it('shows the line only when the utility lists more than one record', () => {
    fc.assert(
      fc.property(answerArb, fc.integer({ min: -3, max: 400 }), (answer, recordCount) => {
        const view = buildAnswerView({ ...answer, recordCount })
        if (recordCount > 1) {
          expect(view.recordsLine).toBe(`The utility lists ${recordCount} records at this address. Aavi shows the most serious one.`)
        } else {
          expect(view.recordsLine).toBeUndefined()
          expect('recordsLine' in view).toBe(false)
        }
      }),
      { numRuns: 300 },
    )
  })
})
