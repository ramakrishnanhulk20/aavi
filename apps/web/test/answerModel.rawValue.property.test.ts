// Feature: site-hero, Property 3: Blank and quoted raw values
// Does not cover: how a row is laid out, or values the route would have cut before sending.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { PartBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb, classArb } from './helpers/answerArb'

const reference = (raw: string | null) => (raw == null || raw === '' ? '(blank in the record)' : '"' + raw + '"')

// Any text a record could hold, quotes and angle brackets included.
const anyPart: fc.Arbitrary<PartBody> = fc.record({
  field: fc.string(),
  role: fc.constantFrom<'official' | 'raise-only'>('official', 'raise-only'),
  raw: fc.oneof(fc.constant(null), fc.constant(''), fc.string(), fc.constantFrom('"', '<img onerror=x>', ' ', '(blank in the record)')),
  class: classArb,
})

describe('Feature: site-hero, Property 3: Blank and quoted raw values', () => {
  it('shows null and empty as blank in the record, and every other value in quotes, unchanged', () => {
    fc.assert(
      fc.property(answerArb, fc.array(anyPart, { minLength: 1, maxLength: 4 }), anyPart, (answer, parts, whole) => {
        const view = buildAnswerView({
          ...answer,
          wholeLine: whole,
          utilitySide: { class: null, parts },
          homeSide: { class: null, parts: [...parts].reverse() },
        })
        expect(view.wholeLine?.row.rawText).toBe(reference(whole.raw))
        expect(view.sides[0]?.rows.map((r) => r.rawText)).toEqual(parts.map((p) => reference(p.raw)))
        expect(view.sides[1]?.rows.map((r) => r.rawText)).toEqual([...parts].reverse().map((p) => reference(p.raw)))
        expect(view.sides[0]?.rows.map((r) => r.field)).toEqual(parts.map((p) => p.field))
      }),
      { numRuns: 300 },
    )
  })
})
