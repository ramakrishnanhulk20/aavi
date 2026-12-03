// Feature: site-hero, Property 4: Non-lead statement depends only on date presence
// Does not cover: the statements of the other three classes, which have one fixed sentence each.
// The property has three cases, not two: a date, no date published, and a date that could not be read.
// Saying "publishes no date" when the read only failed would be a false statement about the utility.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { AsOfBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb } from './helpers/answerArb'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function reference(asOf: AsOfBody): string {
  if (asOf === 'date not published') return "The utility's record says non-lead. The utility publishes no date for this record."
  if (asOf === 'date unavailable') return "The utility's record says non-lead. The record's date could not be read just now."
  const [year, month, day] = asOf.date.split('-')
  return `The utility's record says non-lead, as of ${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}.`
}

describe('Feature: site-hero, Property 4: Non-lead statement depends only on date presence', () => {
  it('gives one of three sentences, picked by the date alone', () => {
    fc.assert(
      fc.property(answerArb, (answer) => {
        const view = buildAnswerView({ ...answer, class: 'non-lead' })
        expect(view.statement).toBe(reference(answer.asOf))
      }),
      { numRuns: 300 },
    )
  })

  it('gives the same sentence for two non-lead answers that differ in everything but the date', () => {
    fc.assert(
      fc.property(answerArb, answerArb, (a, b) => {
        const first = buildAnswerView({ ...a, class: 'non-lead' }).statement
        const second = buildAnswerView({ ...b, class: 'non-lead', asOf: a.asOf }).statement
        expect(second).toBe(first)
      }),
      { numRuns: 200 },
    )
  })
})
