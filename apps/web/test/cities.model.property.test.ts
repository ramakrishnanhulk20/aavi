// Covers the Cities page rules over generated entries: the totals add up, the percent stays between 0 and
// 100, the list order keeps every entry once and sorts by unknown lines, and a well-formed reply always parses.
// It does not cover the fetch or the markup.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  latestOk,
  parseCityEntries,
  share,
  sortForPage,
  totals,
  type CityDay,
  type CityEntry,
} from '../src/site/cities/citiesModel'

const CLASSES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'] as const

function dayName(i: number): string {
  return new Date(Date.UTC(2026, 10, 17 + i)).toISOString().slice(0, 10)
}

const countsArb = fc.tuple(
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.integer({ min: 0, max: 1_000_000 }),
)

// A day is either good, with a total equal to the sum of its counts, or failed with neither.
const dayArb = (i: number): fc.Arbitrary<CityDay> =>
  fc.oneof(
    { weight: 4, arbitrary: countsArb.map(([a, b, c, d]): CityDay => ({
      day: dayName(i),
      status: 'ok',
      total: a + b + c + d,
      counts: { lead: a, 'galvanized-requiring-replacement': b, unknown: c, 'non-lead': d },
    })) },
    { weight: 1, arbitrary: fc.constant<CityDay>({ day: dayName(i), status: 'feed-error', total: null, counts: null }) },
  )

const daysArb = fc
  .integer({ min: 0, max: 8 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => dayArb(i))))

const keyArb = fc.stringMatching(/^[a-z]{1,8}$/)

const entryArb = (key: string): fc.Arbitrary<CityEntry> =>
  fc.record({
    key: fc.constant(key),
    name: fc.constant(`${key} water`),
    publisherPage: fc.constant('https://example.gov/lead'),
    city: fc.option(fc.constant(key), { nil: null }),
    state: fc.constant('XX'),
    status: fc.constant(null),
    takenAt: fc.option(fc.constant('2026-12-03T06:00:00.000Z'), { nil: null }),
    stale: fc.boolean(),
    days: daysArb,
    fieldsChangedOn: fc.constant([]),
    countDrops: fc.constant([]),
  })

const entriesArb = fc
  .uniqueArray(keyArb, { minLength: 0, maxLength: 12 })
  .chain((keys) => fc.tuple(...keys.map(entryArb)))

describe('totals', () => {
  it('holds a total equal to the sum of its four counts, and counts only the entries it summed', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const sum = totals(entries)
        const parts = CLASSES.reduce((acc, c) => acc + sum.counts[c], 0)
        expect(sum.total).toBe(parts)
        expect(sum.cities).toBe(entries.filter((e) => latestOk(e) !== null).length)
      }),
      { numRuns: 300 },
    )
  })
})

describe('share', () => {
  it('stays within 0 and 100 for any part and whole, including a part above its whole', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000_000 }), fc.integer({ min: 0, max: 2_000_000_000 }), (part, whole) => {
        const percent = share(part, whole)
        expect(percent).toBeGreaterThanOrEqual(0)
        expect(percent).toBeLessThanOrEqual(100)
      }),
      { numRuns: 500 },
    )
  })

  it('is exact when the part is a share of a larger whole', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.integer({ min: 0, max: 1_000_000 }), (whole, extra) => {
        const part = Math.min(extra, whole)
        expect(share(part, whole)).toBeCloseTo((part / whole) * 100, 9)
      }),
      { numRuns: 300 },
    )
  })
})

describe('sortForPage', () => {
  it('keeps every entry exactly once and orders by unknown lines, with entries that have no count last', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const sorted = sortForPage(entries)
        expect([...sorted.map((e) => e.key)].sort()).toEqual([...entries.map((e) => e.key)].sort())
        const unknownOf = (e: CityEntry): number | null => latestOk(e)?.counts?.unknown ?? null
        let seenMissing = false
        let previous = Number.POSITIVE_INFINITY
        for (const entry of sorted) {
          const unknown = unknownOf(entry)
          if (unknown === null) {
            seenMissing = true
            continue
          }
          expect(seenMissing).toBe(false)
          expect(unknown).toBeLessThanOrEqual(previous)
          previous = unknown
        }
      }),
      { numRuns: 300 },
    )
  })
})

describe('parseCityEntries', () => {
  it('reads back any well-formed list after it has been through JSON', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const wire = JSON.parse(JSON.stringify({ cities: entries })) as unknown
        expect(parseCityEntries(wire)).toEqual(entries)
      }),
      { numRuns: 200 },
    )
  })
})
