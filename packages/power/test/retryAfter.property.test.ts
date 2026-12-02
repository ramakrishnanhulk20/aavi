// Covers only how callApi reads the Retry-After header of a 429 reply. It does
// not cover other status codes, body reading, timeouts or the size caps, which
// failures.test.ts handles. Headers are built with the platform Headers class,
// which trims leading and trailing spaces and tabs from a value, so the oracle
// trims the same two characters before it judges the number.

import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { callApi, LOOKUP_RESPONSE_CAP, LOOKUP_TIMEOUT_MS, type ApiOutcome } from '../src/http.js'
import { createFakeFetch, respond } from './support/fakeFetch.js'

async function waitFor(header: string): Promise<ApiOutcome> {
  const fake = createFakeFetch([respond(() => new Response('', { status: 429, headers: { 'retry-after': header } }))])
  return callApi(fake.fetch, {
    method: 'GET',
    url: new URL('https://aavi.vercel.app/api/cities'),
    timeoutMs: LOOKUP_TIMEOUT_MS,
    maxBytes: LOOKUP_RESPONSE_CAP,
  })
}

function expectedWait(header: string): number | undefined {
  const trimmed = header.replace(/^[ \t]+|[ \t]+$/g, '')
  if (!/^[0-9]{1,4}$/.test(trimmed)) return undefined
  const n = Number(trimmed)
  return n >= 1 && n <= 3600 ? n : undefined
}

function expectOutcome(outcome: ApiOutcome, wait: number | undefined): void {
  expect(outcome.kind).toBe('failed')
  if (outcome.kind !== 'failed') return
  if (wait === undefined) expect('waitSeconds' in outcome).toBe(false)
  else expect(outcome.waitSeconds).toBe(wait)
}

// Header values hold bytes 0x20 to 0x7e and tab, the range Headers accepts.
const headerChar = fc.constantFrom(...Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)), '\t')
const anyHeader = fc.string({ unit: headerChar, maxLength: 12 })
const digits = fc.stringMatching(/^[0-9]{1,6}$/)
const inRange = fc.integer({ min: 1, max: 3600 })
// Leading zeros push the digit count past 4 for some values, which gives no wait.
const zeroPadded = fc.tuple(fc.integer({ min: 0, max: 5 }), inRange).map(([z, n]) => '0'.repeat(z) + String(n))
const outOfRange = fc.oneof(fc.integer({ min: 3601, max: 99999 }), fc.constant(0))

describe('Property 4: Retry-After states a wait only inside its range', () => {
  /**
   * **Validates: Requirements 12.6, 12.7**
   */
  it('gives a wait of N for a whole number from 1 to 3600, and no wait otherwise', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(anyHeader, digits, zeroPadded, inRange.map(String), outOfRange.map(String)), async (header) => {
        expectOutcome(await waitFor(header), expectedWait(header))
      }),
      { numRuns: 300 },
    )
  })

  /**
   * **Validates: Requirements 12.6**
   */
  it('gives the same wait for every whole number from 1 to 3600', async () => {
    await fc.assert(
      fc.asyncProperty(inRange, async (n) => {
        expectOutcome(await waitFor(String(n)), n)
      }),
      { numRuns: 300 },
    )
  })

  /**
   * **Validates: Requirements 12.7**
   */
  it('gives no wait for a number above 3600 or zero', async () => {
    await fc.assert(
      fc.asyncProperty(outOfRange, async (n) => {
        expectOutcome(await waitFor(String(n)), undefined)
      }),
      { numRuns: 200 },
    )
  })

  describe('named header values', () => {
    const cases: Array<[string, number | undefined]> = [
      ['5', 5],
      ['1', 1],
      ['3600', 3600],
      ['+5', undefined],
      ['5.0', undefined],
      [' 5', 5],
      ['0', undefined],
      ['0005', 5],
      ['00001', undefined],
      ['3601', undefined],
      ['1e2', undefined],
      ['Wed, 21 Oct 2026 07:28:00 GMT', undefined],
      ['', undefined],
    ]
    for (const [header, wait] of cases) {
      it(`${JSON.stringify(header)} gives ${wait === undefined ? 'no wait' : `a wait of ${wait}`}`, async () => {
        expectOutcome(await waitFor(header), wait)
      })
    }
  })
})
