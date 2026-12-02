// Covers city_stats on recorded replies with a fake fetch: the request URL,
// the mapped fields, and the two response caps. It does not cover the server
// wiring or input refusal (requests tests), and the generated cases are in
// stats.property.test.ts.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CITY_KEYS } from '../src/cityKeys.js'
import { CITIES_RESPONSE_CAP, LOOKUP_RESPONSE_CAP } from '../src/http.js'
import { STATS_STATEMENT, buildStatsRequest, mapStats, runCityStats } from '../src/stats.js'
import type { StatsResult } from '../src/stats.js'
import { SERVICE, SERVICE_STATE, STATS_STATE } from '../src/wording.js'
import { createFakeFetch, jsonResponse, respond } from './support/fakeFetch.js'

interface Day {
  day: string
  status: string
  total: number | null
  counts: Record<string, number> | null
}
interface City extends Record<string, unknown> {
  key: string
  name: string
  publisherPage: string
  status: string | null
  takenAt: string | null
  stale: boolean
  days: Day[]
  countDrops: string[]
}
interface Reply {
  cities: City[]
}

function load(name: string): Reply {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Reply
}
const ALL = (): Reply => load('cities.all.json')
const DETROIT = (): Reply => load('cities.detroit.json')

function first(reply: Reply): City {
  const city = reply.cities[0]
  if (city === undefined) throw new Error('fixture has no city')
  return city
}

async function run(city: string, body: unknown, status = 200) {
  const fake = createFakeFetch([respond(() => jsonResponse(JSON.stringify(body), { status }))])
  const out = await runCityStats(fake.fetch, { city })
  return { out, calls: fake.calls }
}

function stats(result: StatsResult) {
  if (result.state !== STATS_STATE) throw new Error(`expected stats, got ${result.state}`)
  return result.cities
}

const PLAIN: StatsResult = { state: SERVICE_STATE, statement: SERVICE }

describe('request URL', () => {
  it.each(CITY_KEYS)('asks for %s with one source parameter', async (key) => {
    const body = { cities: ALL().cities.filter((c) => c.key === key) }
    const { out, calls } = await run(key, body)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      url: `https://aavi.vercel.app/api/cities?source=${key}`,
      method: 'GET',
      headers: { accept: 'application/json' },
      body: undefined,
    })
    expect(stats(out.structuredContent).map((c) => c.key)).toEqual([key])
  })

  it('asks for all cities with no query', async () => {
    const { out, calls } = await run('all', ALL())
    expect(calls[0]?.url).toBe('https://aavi.vercel.app/api/cities')
    expect(stats(out.structuredContent)).toHaveLength(10)
  })

  it('builds the request with the cities cap and no body', () => {
    const req = buildStatsRequest({ city: 'detroit' })
    expect(req.maxBytes).toBe(CITIES_RESPONSE_CAP)
    expect(req.body).toBeUndefined()
    expect(req.method).toBe('GET')
  })
})

describe('fields from the recorded replies', () => {
  it('maps the recorded Detroit reply', async () => {
    const reply = DETROIT()
    const city = first(reply)
    const lastDay = city.days[city.days.length - 1]
    if (lastDay === undefined || lastDay.counts === null) throw new Error('fixture last day is not ok')
    const { out } = await run('detroit', reply)
    const mapped = stats(out.structuredContent)[0]
    expect(out.structuredContent.state).toBe(STATS_STATE)
    expect(mapped).toMatchObject({
      key: 'detroit',
      name: { label: 'quoted public-record text', text: city.name },
      link: 'https://detroitmi.gov/LSLR',
      latestStatus: 'ok',
      latestStatusAt: city.takenAt,
      countsAsOf: lastDay.day,
      stale: city.stale,
      daysOfHistory: city.days.length,
      countDropDays: city.countDrops,
    })
    expect(mapped?.counts).toEqual(lastDay.counts)
    const sum = Object.values(lastDay.counts).reduce((a, b) => a + b, 0)
    expect(mapped?.unknownSharePercent).toBe(Math.round(((lastDay.counts['unknown'] ?? 0) / sum) * 1000) / 10)
    expect(out.structuredContent).toMatchObject({ statement: STATS_STATEMENT })
  })

  it('maps all ten recorded cities in order', async () => {
    const { out } = await run('all', ALL())
    expect(stats(out.structuredContent).map((c) => c.key)).toEqual([...CITY_KEYS])
  })

  it('shows the text block with the quoted name and the statement', async () => {
    const { out } = await run('detroit', DETROIT())
    const text = out.content[0]?.text ?? ''
    expect(text).toContain(STATS_STATEMENT)
    expect(text).toContain('[quoted public-record text: "Detroit Water and Sewerage Department"]')
    expect(text).toContain('unknown share percent: ')
  })
})

describe('latest day and counts', () => {
  it('takes counts from the earlier ok day when the latest day failed', async () => {
    const reply = DETROIT()
    const city = first(reply)
    const earlier = city.days[city.days.length - 1]
    if (earlier === undefined) throw new Error('fixture has no days')
    city.days.push({ day: '2099-01-01', status: 'feed-error', total: null, counts: null })
    const { out } = await run('detroit', reply)
    const mapped = stats(out.structuredContent)[0]
    expect(mapped?.countsAsOf).toBe(earlier.day)
    expect(mapped?.counts).toEqual(earlier.counts)
    expect(mapped?.daysOfHistory).toBe(city.days.length)
  })

  it('gives null counts and null share when no day is ok', async () => {
    const reply = DETROIT()
    const city = first(reply)
    city.days = city.days.map((d) => ({ ...d, status: 'feed-error', total: null, counts: null }))
    const { out } = await run('detroit', reply)
    const mapped = stats(out.structuredContent)[0]
    expect(mapped).toMatchObject({ counts: null, countsAsOf: null, unknownSharePercent: null })
    expect(out.content[0]?.text).toContain('counts: none from a day with status ok')
  })

  it('gives a null share when the four counts are zero', async () => {
    const reply = DETROIT()
    const city = first(reply)
    city.days = [
      {
        day: '2026-11-17',
        status: 'ok',
        total: 0,
        counts: { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 },
      },
    ]
    const { out } = await run('detroit', reply)
    const mapped = stats(out.structuredContent)[0]
    expect(mapped?.unknownSharePercent).toBeNull()
    expect(mapped?.counts).toEqual({ lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 })
  })

  it('rounds the share to one decimal', () => {
    const reply = DETROIT()
    const city = first(reply)
    city.days = [
      {
        day: '2026-11-17',
        status: 'ok',
        total: 3,
        counts: { lead: 1, 'galvanized-requiring-replacement': 0, unknown: 1, 'non-lead': 1 },
      },
    ]
    const result = mapStats({ kind: 'json', value: reply }, 'detroit')
    expect(stats(result)[0]?.unknownSharePercent).toBe(33.3)
  })

  it('reports days of history as the number of day rows', async () => {
    const { out } = await run('all', ALL())
    const days = stats(out.structuredContent).map((c) => c.daysOfHistory)
    expect(days).toEqual(ALL().cities.map((c) => c.days.length))
  })

  it('passes stale true on', async () => {
    const reply = DETROIT()
    first(reply).stale = true
    const { out } = await run('detroit', reply)
    expect(stats(out.structuredContent)[0]?.stale).toBe(true)
    expect(out.content[0]?.text).toContain('stale: true')
  })

  it('passes the countDrops dates on as given', async () => {
    const reply = DETROIT()
    first(reply).countDrops = ['2026-11-20', '2026-11-18']
    const { out } = await run('detroit', reply)
    expect(stats(out.structuredContent)[0]?.countDropDays).toEqual(['2026-11-20', '2026-11-18'])
    expect(out.content[0]?.text).toContain('days the counts fell: 2026-11-20, 2026-11-18')
  })
})

describe('keyed call checks', () => {
  it('gives the plain non-answer for two cities on a keyed call', async () => {
    const { out } = await run('detroit', ALL())
    expect(out.structuredContent).toEqual(PLAIN)
  })

  it('gives the plain non-answer when the reply city differs from the key asked', async () => {
    const { out } = await run('denver', DETROIT())
    expect(out.structuredContent).toEqual(PLAIN)
  })

  it('gives the plain non-answer for no city on a keyed call', async () => {
    const { out } = await run('detroit', { cities: [] })
    expect(out.structuredContent).toEqual(PLAIN)
  })
})

describe('links', () => {
  it.each(['http://detroitmi.gov/LSLR', 'javascript:alert(1)', '', 'not a url'])(
    'drops a publisherPage of %j',
    async (page) => {
      const reply = DETROIT()
      first(reply).publisherPage = page
      const { out } = await run('detroit', reply)
      const mapped = stats(out.structuredContent)[0]
      expect(mapped).toBeDefined()
      expect('link' in (mapped ?? {})).toBe(false)
      expect(out.content[0]?.text).not.toContain('link:')
    },
  )
})

describe('response size', () => {
  function tenCityBody(): string {
    const template = first(ALL())
    const source = template.days
    if (source.length === 0) throw new Error('fixture has no days')
    const days = Array.from({ length: 90 }, (_, i) => {
      const row = source[i % source.length] as Day
      const date = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10)
      return { ...row, day: date }
    })
    const cities = CITY_KEYS.map((key) => ({ ...template, key, days }))
    return JSON.stringify({ cities })
  }

  it('gives typed fields for a body between 64 KB and 256 KB', async () => {
    const text = tenCityBody()
    const size = Buffer.byteLength(text)
    expect(size).toBeGreaterThan(LOOKUP_RESPONSE_CAP)
    expect(size).toBeLessThan(CITIES_RESPONSE_CAP)
    const fake = createFakeFetch([respond(() => jsonResponse(text))])
    const out = await runCityStats(fake.fetch, { city: 'all' })
    const cities = stats(out.structuredContent)
    expect(cities).toHaveLength(10)
    expect(cities.every((c) => c.daysOfHistory === 90)).toBe(true)
    expect(cities.every((c) => c.counts !== null)).toBe(true)
  })

  it('gives the plain non-answer for a body one byte over 256 KB', async () => {
    const base = tenCityBody()
    const padded = base + ' '.repeat(CITIES_RESPONSE_CAP + 1 - Buffer.byteLength(base))
    expect(Buffer.byteLength(padded)).toBe(CITIES_RESPONSE_CAP + 1)
    const fake = createFakeFetch([respond(() => jsonResponse(padded))])
    const out = await runCityStats(fake.fetch, { city: 'all' })
    expect(out.structuredContent).toEqual(PLAIN)
  })

  it('reads a body of exactly 256 KB', async () => {
    const base = tenCityBody()
    const padded = base + ' '.repeat(CITIES_RESPONSE_CAP - Buffer.byteLength(base))
    const fake = createFakeFetch([respond(() => jsonResponse(padded))])
    const out = await runCityStats(fake.fetch, { city: 'all' })
    expect(out.structuredContent.state).toBe(STATS_STATE)
  })
})

describe('failures', () => {
  it('gives the plain non-answer for a 500 and shows no status code', async () => {
    const { out } = await run('detroit', DETROIT(), 500)
    expect(out.structuredContent).toEqual(PLAIN)
    expect(out.content[0]?.text).not.toMatch(/\d/)
  })
})
