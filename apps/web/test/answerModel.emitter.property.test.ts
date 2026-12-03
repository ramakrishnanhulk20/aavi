// Feature: site-hero, Property 2: Ghost emitter choice
// Does not cover: whether the ghost shows at all (Property 1) or how it is drawn.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb } from './helpers/answerArb'

describe('Feature: site-hero, Property 2: Ghost emitter choice', () => {
  it('rises from the meter when the home segment is lead, else from the curb stop', () => {
    fc.assert(
      fc.property(answerArb, (answer) => {
        const side = answer.homeSide
        const home = side !== 'not-published' && side.class !== null ? side.class : answer.class
        const expected = home === 'lead' ? [1014, 740] : [820, 770]
        expect(buildAnswerView(answer).ghost.emitter).toEqual(expected)
      }),
      { numRuns: 300 },
    )
  })
})
