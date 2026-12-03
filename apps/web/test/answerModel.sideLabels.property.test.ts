// Feature: site-hero, Property 6: Side classification labels
// Does not cover: the part rows of a side (Property 3) or the size the label is drawn at.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { SideBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb, sideArb } from './helpers/answerArb'

const WORDS: Record<string, string> = {
  lead: 'LEAD',
  'galvanized-requiring-replacement': 'GALVANIZED',
  unknown: 'UNKNOWN',
  'non-lead': 'NON-LEAD',
}

// The three-way branch of Requirements 13.13 to 13.15.
function reference(side: SideBody | 'not-published'): { classWord: string; note: string | null } {
  if (side === 'not-published') return { classWord: 'NOT PUBLISHED', note: 'The utility does not publish this part.' }
  if (side.class === null) {
    return { classWord: 'NOT CLASSIFIED', note: 'The utility does not classify this side on its own. The whole-line class applies.' }
  }
  return { classWord: WORDS[side.class] as string, note: null }
}

describe('Feature: site-hero, Property 6: Side classification labels', () => {
  it('labels each side by its own class, or says it is not classified, or not published', () => {
    fc.assert(
      fc.property(answerArb, sideArb, sideArb, (answer, utilitySide, homeSide) => {
        const view = buildAnswerView({ ...answer, utilitySide, homeSide })
        expect(view.sides).toHaveLength(2)
        expect(view.sides[0]?.label).toBe('UTILITY SIDE')
        expect(view.sides[1]?.label).toBe('HOME SIDE')
        for (const [index, side] of [utilitySide, homeSide].entries()) {
          const expected = reference(side)
          expect(view.sides[index]?.classWord).toBe(expected.classWord)
          expect(view.sides[index]?.note).toBe(expected.note)
          // A side with no class of its own never borrows a class colour.
          expect(view.sides[index]?.classColor === null).toBe(side === 'not-published' || side.class === null)
          expect(view.sides[index]?.rows).toHaveLength(side === 'not-published' ? 0 : side.parts.length)
        }
      }),
      { numRuns: 300 },
    )
  })
})
