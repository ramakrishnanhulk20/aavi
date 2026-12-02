// Covers city_stats over generated cities replies: the unknown share rule
// (Property 12), https-or-absent links (Property 2, stats part) and the plain
// non-answer on any failure (Property 3, stats part). It does not cover exact
// URLs or recorded fields (stats.test.ts) or the lookup tool.
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { CITY_KEYS } from '../src/cityKeys.js'
import { CITIES_RESPONSE_CAP } from '../src/http.js'
import { citiesReply } from '../src/replySchemas.js'
import { renderStats, runCityStats } from '../src/stats.js'
import type { StatsResult } from '../src/stats.js'
import { CITY_STATUSES, SERVICE, SERVICE_STATE, STATS_STATE } from '../src/wording.js'
import { createFakeFetch, jsonResponse, reject, respond } from './support/fakeFetch.js'

const NUM_RUNS = 200

const countArb = fc.integer({ min: 0, max: 5_000_000 })

const countsArb = fc.record({
  lead: countArb,
  'galvanized-requiring-replacement': countArb,
  unknown: countArb,
  'non-lead': countArb,
})

const sparseCountsArb = fc.oneof(
  countsArb,
  fc.constant({ lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 }),
  fc.record({
    lead: fc.constant(0),
    'galvanized-requiring-replacement': fc.constant(0),
    unknown: countArb,
    'non-lead': fc.constant(0),
  }),
)

const dayArb = fc
  .record({
    offset: fc.integer({ min: 0, max: 3000 }),
    status: fc.constantFrom(...CITY_STATUSES),
    counts: sparseCountsArb,
  })
  .map(({ offset, status, counts }) => ({
    offset,
    day: new Date(Date.UTC(2020, 0, 1 + offset)).toISOString().slice(0, 10),
    status,
    total: status === 'ok' ? 1 : null,
    counts: status === 'ok' ? counts : null,
  }))

const daysArb = fc.uniqueArray(dayArb, { selector: (d) => d.offset, maxLength: 90 }).chain((days) =>
  fc.shuffledSubarray(days, { minLength: days.length, maxLength: days.length }),
)

const linkArb = fc.oneof(
  fc.webUrl({ validSchemes: ['https'] }),
  fc.webUrl({ validSchemes: ['http'] }),
  fc.constantFrom(
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,x',
    '  https://example.org/a b  ',
    'https://exa\tmple.org/x',
    '',
    'not a url',
    'ftp://example.org',
  ),
  fc.string(),
)

function cityArb(key: string, link: fc.Arbitrary<string>) {
  return fc.record({
    key: fc.constant(key),
    name: fc.string({ maxLength: 300 }),
    publisherPage: link,
    city: fc.constant(null),
    state: fc.constant('MI'),
    status: fc.constantFrom(...CITY_STATUSES, null),
    takenAt: fc.constant(null),
    stale: fc.boolean(),
    days: daysArb,
    countDrops: fc.constant([] as string[]),
  })
}

const oneKeyArb = fc.constantFrom(...CITY_KEYS)

const allBodyArb = fc
  .uniqueArray(oneKeyArb, { maxLength: 10 })
  .chain((keys) => fc.tuple(...keys.map((k) => cityArb(k, linkArb))))
  .map((cities) => ({ cities }))

function structured(out: { structuredContent: StatsResult }): StatsResult {
  return out.structuredContent
}

async function runAll(body: unknown) {
  const fake = createFakeFetch([respond(() => jsonResponse(JSON.stringify(body)))])
  return runCityStats(fake.fetch, { city: 'all' })
}

describe('Property 12: unknown share', () => {
  it('is null without counts, null at a zero sum, else unknown over the sum, one decimal, 0 to 100', async () => {
    await fc.assert(
      fc.asyncProperty(allBodyArb, async (body) => {
        const parsed = citiesReply.safeParse(body)
        expect(parsed.success).toBe(true)
        const result = structured(await runAll(body))
        if (result.state !== STATS_STATE) throw new Error('expected stats')
        expect(result.cities).toHaveLength(body.cities.length)
        result.cities.forEach((mapped, i) => {
          const sent = body.cities[i]
          if (sent === undefined) throw new Error('missing city')
          const ok = sent.days.filter((d) => d.status === 'ok' && d.counts !== null)
          const newest = ok.reduce<(typeof ok)[number] | undefined>(
            (best, d) => (best === undefined || d.day > best.day ? d : best),
            undefined,
          )
          if (newest === undefined || newest.counts === null) {
            expect(mapped.counts).toBeNull()
            expect(mapped.countsAsOf).toBeNull()
            expect(mapped.unknownSharePercent).toBeNull()
            return
          }
          expect(mapped.countsAsOf).toBe(newest.day)
          expect(mapped.counts).toEqual(newest.counts)
          const sum = Object.values(newest.counts).reduce((a, b) => a + b, 0)
          if (sum === 0) {
            expect(mapped.unknownSharePercent).toBeNull()
            return
          }
          const share = mapped.unknownSharePercent
          expect(share).not.toBeNull()
          if (share === null) return
          expect(share).toBeGreaterThanOrEqual(0)
          expect(share).toBeLessThanOrEqual(100)
          expect(Math.abs(share - (newest.counts.unknown * 100) / sum)).toBeLessThanOrEqual(0.05 + 1e-9)
          expect(Math.abs(share * 10 - Math.round(share * 10))).toBeLessThan(1e-6)
        })
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

describe('Property 2 (stats part): links are https or absent', () => {
  it('every city link is the parsed href of an https URL, or absent', async () => {
    await fc.assert(
      fc.asyncProperty(allBodyArb, async (body) => {
        const result = structured(await runAll(body))
        if (result.state !== STATS_STATE) throw new Error('expected stats')
        for (const mapped of result.cities) {
          if (!('link' in mapped) || mapped.link === undefined) continue
          const url = new URL(mapped.link)
          expect(url.protocol).toBe('https:')
          expect(mapped.link).toBe(url.href)
        }
        const text = renderStats(result)
        for (const line of text.split('\n')) {
          if (line.startsWith('link: ')) expect(line.slice(6).startsWith('https://')).toBe(true)
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('a non-https publisherPage never gives a link', async () => {
    const badLink = fc.oneof(
      fc.webUrl({ validSchemes: ['http'] }),
      fc.constantFrom('javascript:alert(1)', 'JaVaScRiPt:x', 'data:text/html,x', '', 'not a url', 'ftp://example.org'),
    )
    await fc.assert(
      fc.asyncProperty(cityArb('detroit', badLink), async (city) => {
        const result = structured(await runAll({ cities: [city] }))
        if (result.state !== STATS_STATE) throw new Error('expected stats')
        expect(result.cities[0]).toBeDefined()
        expect('link' in (result.cities[0] ?? {})).toBe(false)
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

const PLAIN_TEXT = renderStats({ state: SERVICE_STATE, statement: SERVICE })

const wrongShapeArb = fc
  .jsonValue()
  .filter((v) => !citiesReply.safeParse(v).success)

const failureArb: fc.Arbitrary<{ label: string; step: () => ReturnType<typeof respond>; marker: string }> = fc.oneof(
  fc
    .oneof(fc.integer({ min: 100, max: 199 }), fc.integer({ min: 300, max: 599 }))
    .filter((s) => s !== 429)
    .map((status) => ({
      label: 'status',
      marker: 'SECRETBODY',
      step: () => respond(() => new Response('SECRETBODY', { status })),
    })),
  fc.constantFrom(301, 302, 303, 307, 308).map((status) => ({
    label: 'redirect',
    marker: 'SECRETBODY',
    step: () =>
      respond(() => new Response('SECRETBODY', { status, headers: { location: 'https://elsewhere.example/' } })),
  })),
  fc.integer({ min: 1, max: 3000 }).map((extra) => ({
    label: 'over cap',
    marker: 'SECRETBODY',
    step: () =>
      respond(() =>
        jsonResponse(JSON.stringify({ cities: [], pad: 'SECRETBODY'.repeat(1) }) + ' '.repeat(CITIES_RESPONSE_CAP + extra)),
      ),
  })),
  fc
    .string({ minLength: 1 })
    .filter((s) => {
      try {
        JSON.parse(s)
        return false
      } catch {
        return true
      }
    })
    .map((text) => ({
      label: 'not json',
      marker: text,
      step: () => respond(() => jsonResponse(text)),
    })),
  wrongShapeArb.map((value) => ({
    label: 'wrong shape',
    marker: 'SECRETBODY',
    step: () => respond(() => jsonResponse(JSON.stringify(value))),
  })),
  fc.string({ minLength: 4 }).map((message) => ({
    label: 'rejection',
    marker: message,
    step: () => ({ kind: 'reject', error: new Error(message) }) as ReturnType<typeof respond>,
  })),
)

describe('Property 3 (stats part): any failure is the plain non-answer', () => {
  it('gives service-did-not-answer, no class, and no status, body or exception text', async () => {
    await fc.assert(
      fc.asyncProperty(failureArb, oneKeyArb, fc.boolean(), async (failure, key, all) => {
        const fake = createFakeFetch([failure.step()])
        const out = await runCityStats(fake.fetch, { city: all ? 'all' : key })
        expect(out.structuredContent).toEqual({ state: SERVICE_STATE, statement: SERVICE })
        expect(JSON.stringify(out.structuredContent)).not.toContain('"class"')
        expect(out.content).toHaveLength(1)
        expect(out.content[0]?.text).toBe(PLAIN_TEXT)
        expect(out.content[0]?.text).not.toMatch(/\d/)
        if (failure.marker.length >= 4) expect(out.content[0]?.text).not.toContain(failure.marker)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('gives the plain non-answer for a keyed reply with the wrong city or count', async () => {
    await fc.assert(
      fc.asyncProperty(
        oneKeyArb,
        oneKeyArb.filter((k) => k !== 'detroit'),
        fc.integer({ min: 0, max: 2 }),
        async (asked, other, extra) => {
          const cities = [
            ...(extra === 0 ? [] : [await sampleCity(other)]),
            ...(extra === 2 ? [await sampleCity(asked)] : []),
          ]
          const fake = createFakeFetch([respond(() => jsonResponse(JSON.stringify({ cities })))])
          const out = await runCityStats(fake.fetch, { city: asked })
          const mapped = out.structuredContent
          const rightOne = cities.length === 1 && cities[0]?.key === asked
          if (rightOne) expect(mapped.state).toBe(STATS_STATE)
          else expect(mapped).toEqual({ state: SERVICE_STATE, statement: SERVICE })
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })

  it('gives the plain non-answer when the fetch rejects with a non-Error value', async () => {
    const fake = createFakeFetch([reject('boom')])
    const out = await runCityStats(fake.fetch, { city: 'all' })
    expect(out.structuredContent.state).toBe(SERVICE_STATE)
  })
})

async function sampleCity(key: string) {
  const [city] = fc.sample(cityArb(key, fc.constant('https://example.org/')), { numRuns: 1 })
  if (city === undefined) throw new Error('no sample')
  return city
}
