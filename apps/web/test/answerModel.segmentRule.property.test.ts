// Feature: site-hero, Property 1: Segment class rule and ghost visibility
// Does not cover: where the ghost rises from (Property 2) or how a segment is drawn.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { AnswerBody, Class, SideBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb } from './helpers/answerArb'

// Written from Requirements 13.2 to 13.4, not from the model.
function segment(side: SideBody | 'not-published', answerClass: Class): Class {
  if (side === 'not-published') return answerClass
  return side.class === null ? answerClass : side.class
}

function reference(answer: AnswerBody) {
  const utility = segment(answer.utilitySide, answer.class)
  const home = segment(answer.homeSide, answer.class)
  return { utility, home, ghost: utility === 'lead' || home === 'lead' }
}

describe('Feature: site-hero, Property 1: Segment class rule and ghost visibility', () => {
  it('takes each segment from its own side when that side has a class, else from the answer', () => {
    fc.assert(
      fc.property(answerArb, (answer) => {
        const expected = reference(answer)
        const view = buildAnswerView(answer)
        expect(view.segments).toEqual({ utility: expected.utility, home: expected.home })
        expect(view.ghost.show).toBe(expected.ghost)
      }),
      { numRuns: 300 },
    )
  })
})
