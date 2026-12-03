// Feature: site-hero, Property 7: No banned word in generated text (answer model half)
// Does not cover: words inside a utility's own record value. Those are shown as the utility wrote them,
// so the generator draws record text from letters that cannot spell a banned word.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildAnswerView } from '../src/ui/answerModel'
import { answerArb, bannedIn, stringsIn } from './helpers/answerArb'

describe('Feature: site-hero, Property 7: No banned word in generated text', () => {
  it('finds a banned word when one is there, so the scan itself is checked', () => {
    expect(bannedIn('Your water is SAFE to drink')).toEqual(['safe'])
    expect(bannedIn('There is no lead here')).toEqual(['no lead'])
    expect(bannedIn(`a${String.fromCharCode(0x2014)}b`)).toEqual(['long dash'])
    expect(bannedIn("The utility's record says non-lead.")).toEqual([])
  })

  it('writes no banned word and never says a home is safe, for any answer', () => {
    fc.assert(
      fc.property(answerArb, (answer) => {
        const strings = stringsIn(buildAnswerView(answer))
        expect(strings.length).toBeGreaterThan(8)
        for (const text of strings) {
          expect(bannedIn(text), text).toEqual([])
          expect(/safe/i.test(text), text).toBe(false)
        }
      }),
      { numRuns: 400 },
    )
  })
})
