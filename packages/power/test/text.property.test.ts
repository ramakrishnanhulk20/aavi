// Covers cleanText, quoted and renderQuoted on generated strings only. It does not
// check how any tool picks a cap or which fields are quoted.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { QUOTED_LABEL, cleanText, quoted, renderQuoted } from '../src/text.js'

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

const unit = fc.oneof(
  fc.integer({ min: 0x00, max: 0x1f }),
  fc.integer({ min: 0x7f, max: 0x9f }),
  fc.constantFrom(0x2028, 0x2029),
  fc.integer({ min: 0xd800, max: 0xdfff }),
  fc.integer({ min: 0x20, max: 0x7e }),
  fc.integer({ min: 0xa0, max: 0xd7ff }),
  fc.constantFrom(0x22, 0x5c),
)

const anyText = fc
  .array(unit, { maxLength: 80 })
  .map((units) => units.map((u) => String.fromCharCode(u)).join(''))

const cap = fc.integer({ min: 0, max: 100 })

const PREFIX = `[${QUOTED_LABEL}: `
const SUFFIX = ']'

describe('cleanText', () => {
  it('Property 5: no control character, within the cap, idempotent', () => {
    // **Validates: Requirements 8.3, 8.4, 8.5**
    fc.assert(
      fc.property(anyText, cap, (s, n) => {
        const out = cleanText(s, n)
        expect(CONTROL.test(out)).toBe(false)
        expect(out.length).toBeLessThanOrEqual(n)
        expect(cleanText(out, n)).toBe(out)
      }),
      { numRuns: 300 },
    )
  })
})

describe('renderQuoted', () => {
  it('Property 6: the quotation parses back to cleanText and the rest is fixed', () => {
    // **Validates: Requirements 8.3, 8.4, 8.5**
    fc.assert(
      fc.property(anyText, anyText, cap, (s, other, n) => {
        const rendered = renderQuoted(quoted(s, n))
        expect(rendered.startsWith(PREFIX)).toBe(true)
        expect(rendered.endsWith(SUFFIX)).toBe(true)
        const quotation = rendered.slice(PREFIX.length, rendered.length - SUFFIX.length)
        expect(JSON.parse(quotation)).toBe(cleanText(s, n))

        const otherRendered = renderQuoted(quoted(other, n))
        const otherQuotation = otherRendered.slice(PREFIX.length, otherRendered.length - SUFFIX.length)
        expect(rendered.replace(quotation, '')).toBe(otherRendered.replace(otherQuotation, ''))
      }),
      { numRuns: 300 },
    )
  })
})
