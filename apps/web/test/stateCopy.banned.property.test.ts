// Feature: site-hero, Property 7: No banned word in generated text (state copy half)
// Does not cover: words inside a reply's own text, such as a utility's name. Those are shown as given.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { EXTRA_COPY, stateCopy } from '../src/ui/stateCopy'
import { bannedIn, stringsIn } from './helpers/answerArb'
import { contextArb, nonAnswerArb } from './helpers/stateArb'

describe('Feature: site-hero, Property 7: No banned word in generated text', () => {
  it('writes no banned word in any title or body', () => {
    fc.assert(
      fc.property(nonAnswerArb, contextArb, (state, context) => {
        for (const text of stringsIn(stateCopy(state, context))) expect(bannedIn(text), text).toEqual([])
      }),
      { numRuns: 400 },
    )
  })

  it('writes no banned word in the words a card draws around its lists', () => {
    const strings = [...stringsIn(EXTRA_COPY), EXTRA_COPY.epaId('XK0001800')]
    expect(strings.length).toBeGreaterThanOrEqual(4)
    for (const text of strings) expect(bannedIn(text), text).toEqual([])
  })
})
