// Feature: site-hero, Property 11: retryAfterSeconds normalization
// Does not cover: a Retry-After given as an HTTP date. The route sends whole seconds only, so a date reads as null.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseLookupReply } from '../src/client/lookupReply'

const REFUSED = { state: 'refused', reason: 'too-many-requests' }

// The reference: a whole number of 1 or more written as plain digits, of at most nine digits.
function reference(header: string | null): number | null {
  if (header === null) return null
  const n = Number.parseInt(header, 10)
  if (!Number.isInteger(n) || n < 1) return null
  if (String(n) !== header || header.length > 9) return null
  return n
}

const header = fc.oneof(
  fc.constant(null),
  fc.integer({ min: -50, max: 5000 }).map(String),
  fc.nat({ max: 999_999_999 }).map(String),
  fc.bigInt({ min: 1_000_000_000n, max: 10n ** 30n }).map(String),
  fc.double({ noNaN: true, min: -100, max: 100 }).map(String),
  fc.nat({ max: 600 }).map((n) => `0${n}`),
  fc.nat({ max: 600 }).map((n) => ` ${n}`),
  fc.nat({ max: 600 }).map((n) => `${n} `),
  fc.nat({ max: 600 }).map((n) => `+${n}`),
  fc.nat({ max: 600 }).map((n) => `${n}s`),
  fc.constantFrom('', '0', '-1', '1e3', '0x10', 'soon', 'NaN', 'Infinity', 'Wed, 21 Oct 2026 07:28:00 GMT', '30, 60'),
  fc.string(),
)

describe('Feature: site-hero, Property 11: retryAfterSeconds normalization', () => {
  it('gives a whole number of 1 or more for a positive integer header and null for every other value', () => {
    fc.assert(
      fc.property(header, (value) => {
        const parsed = parseLookupReply(429, value, REFUSED)
        expect(parsed).toEqual({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: reference(value) })
      }),
      { numRuns: 500 },
    )
  })

  it('reads the values the route sends', () => {
    expect(parseLookupReply(429, '1', REFUSED)).toMatchObject({ retryAfterSeconds: 1 })
    expect(parseLookupReply(429, '60', REFUSED)).toMatchObject({ retryAfterSeconds: 60 })
    expect(parseLookupReply(429, '0', REFUSED)).toMatchObject({ retryAfterSeconds: null })
    expect(parseLookupReply(429, '-5', REFUSED)).toMatchObject({ retryAfterSeconds: null })
    expect(parseLookupReply(429, '2.5', REFUSED)).toMatchObject({ retryAfterSeconds: null })
  })
})
