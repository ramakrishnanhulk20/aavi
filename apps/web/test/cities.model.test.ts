// Covers the pure rules behind the Cities page: the strict parser, the latest good day, the totals, the
// percent, the health word, the trend and the list order. It does not cover the fetch, the markup or the
// stylesheet. The totals and the order are checked against numbers added up by hand from the saved
// /api/cities reply in test/fixtures/live/cities.json.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  health,
  latestOk,
  parseCityEntries,
  share,
  sortForPage,
  totals,
  unknownTrend,
  type CityDay,
  type CityEntry,
} from '../src/site/cities/citiesModel'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const saved = JSON.parse(readFileSync(join(webRoot, 'test', 'fixtures', 'live', 'cities.json'), 'utf8')) as {
  body: { cities: Record<string, unknown>[] }
}

function copyOfBody(): { cities: Record<string, unknown>[] } {
  return structuredClone(saved.body)
}

function counts(lead: number, grr: number, unknown: number, nonLead: number) {
  return { lead, 'galvanized-requiring-replacement': grr, unknown, 'non-lead': nonLead }
}

function okDay(day: string, c: ReturnType<typeof counts>): CityDay {
  return { day, status: 'ok', total: c.lead + c['galvanized-requiring-replacement'] + c.unknown + c['non-lead'], counts: c }
}

function failedDay(day: string): CityDay {
  return { day, status: 'feed-error', total: null, counts: null }
}

function entryWith(key: string, days: CityDay[], patch: Partial<CityEntry> = {}): CityEntry {
  const last = days[days.length - 1]
  return {
    key,
    name: `${key} utility`,
    publisherPage: 'https://example.gov/lead',
    city: key,
    state: 'XX',
    status: last?.status ?? null,
    takenAt: last === undefined ? null : `${last.day}T06:00:00.000Z`,
    stale: false,
    days,
    fieldsChangedOn: [],
    countDrops: [],
    ...patch,
  }
}

describe('parseCityEntries on the saved reply', () => {
  it('reads all ten utilities with every field as the route sent it', () => {
    const entries = parseCityEntries(saved.body)
    expect(entries).not.toBeNull()
    expect(entries).toHaveLength(10)
    expect(entries?.map((e) => e.key)).toEqual(saved.body.cities.map((c) => c.key))
    expect(entries?.[0]).toEqual(saved.body.cities[0])
    expect(entries?.[7]?.city).toBeNull()
  })

  it('refuses a body that is not an object holding a cities array', () => {
    for (const bad of [null, undefined, 7, 'cities', [], {}, { cities: 'x' }, { cities: {} }]) {
      expect(parseCityEntries(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('accepts an empty list', () => {
    expect(parseCityEntries({ cities: [] })).toEqual([])
  })
})

describe('parseCityEntries with one wrong field', () => {
  const wrongTop: [string, unknown][] = [
    ['key', 7],
    ['key', ''],
    ['name', null],
    ['publisherPage', 7],
    ['publisherPage', 'javascript:alert(1)'],
    ['publisherPage', 'not a link'],
    ['city', 7],
    ['state', null],
    ['status', 7],
    ['takenAt', 7],
    ['takenAt', 'yesterday'],
    ['stale', 'yes'],
    ['days', {}],
    ['days', null],
    ['fieldsChangedOn', 'Dec 3'],
    ['fieldsChangedOn', ['12/03/2026']],
    ['fieldsChangedOn', [3]],
    ['countDrops', 3],
    ['countDrops', ['soon']],
  ]

  for (const [field, value] of wrongTop) {
    it(`gives null for ${field} set to ${JSON.stringify(value)}`, () => {
      const body = copyOfBody()
      body.cities[3]![field] = value
      expect(parseCityEntries(body)).toBeNull()
    })
  }

  for (const field of ['key', 'name', 'publisherPage', 'city', 'state', 'status', 'takenAt', 'stale', 'days', 'fieldsChangedOn', 'countDrops']) {
    it(`gives null when ${field} is missing`, () => {
      const body = copyOfBody()
      delete body.cities[3]![field]
      expect(parseCityEntries(body)).toBeNull()
    })
  }

  it('gives null when any one entry in the list is wrong', () => {
    const body = copyOfBody()
    body.cities[9] = null as unknown as Record<string, unknown>
    expect(parseCityEntries(body)).toBeNull()
  })

  const countsWith = (patch: Record<string, unknown>) => ({ ...counts(1, 2, 3, 4), ...patch })
  const wrongDay: [string, Record<string, unknown>][] = [
    ['day is a number', { day: 20261203 }],
    ['day is not a date', { day: 'Dec 3' }],
    ['status is null', { status: null }],
    ['total is text', { total: '10' }],
    ['total is negative', { total: -1 }],
    ['total is fractional', { total: 10.5 }],
    ['total is missing', { total: undefined }],
    ['counts is a list', { counts: [1, 2, 3, 4] }],
    ['a count is text', { counts: countsWith({ lead: '1' }) }],
    ['a count is negative', { counts: countsWith({ unknown: -3 }) }],
    ['a count is fractional', { counts: countsWith({ 'non-lead': 0.5 }) }],
    ['a class is missing', { counts: { lead: 1, unknown: 3, 'non-lead': 4 } }],
    ['a class name is the server one with a typo', { counts: { lead: 1, grr: 2, unknown: 3, 'non-lead': 4 } }],
  ]

  for (const [label, patch] of wrongDay) {
    it(`gives null when a day's ${label}`, () => {
      const body = copyOfBody()
      const days = body.cities[0]!.days as Record<string, unknown>[]
      days[2] = { ...days[2]!, ...patch }
      expect(parseCityEntries(JSON.parse(JSON.stringify(body)))).toBeNull()
    })
  }

  it('accepts a failed day whose total and counts are null', () => {
    const body = copyOfBody()
    const days = body.cities[0]!.days as Record<string, unknown>[]
    days[2] = { day: days[2]!.day, status: 'feed-error', total: null, counts: null }
    expect(parseCityEntries(body)).not.toBeNull()
  })
})

describe('latestOk', () => {
  it('is the last day that is ok with counts', () => {
    const entry = entryWith('a', [okDay('2026-12-01', counts(1, 0, 2, 3)), okDay('2026-12-02', counts(1, 0, 1, 4))])
    expect(latestOk(entry)?.day).toBe('2026-12-02')
  })

  it('skips a failed latest day and reads the one before', () => {
    const entry = entryWith('a', [okDay('2026-12-01', counts(1, 0, 2, 3)), failedDay('2026-12-02')])
    expect(latestOk(entry)?.day).toBe('2026-12-01')
  })

  it('is null with no days, or with no good day', () => {
    expect(latestOk(entryWith('a', []))).toBeNull()
    expect(latestOk(entryWith('a', [failedDay('2026-12-02')]))).toBeNull()
  })
})

describe('totals', () => {
  it('adds the latest good day of every entry that has one, by hand', () => {
    const entries = [
      entryWith('a', [okDay('2026-12-01', counts(9, 9, 9, 9)), okDay('2026-12-02', counts(1, 2, 3, 4))]),
      entryWith('b', [okDay('2026-12-01', counts(5, 0, 5, 0)), failedDay('2026-12-02')]),
      entryWith('c', []),
      entryWith('d', [failedDay('2026-12-02')]),
    ]
    expect(totals(entries)).toEqual({
      total: 20,
      counts: counts(6, 2, 8, 4),
      cities: 2,
    })
  })

  it('adds up the ten utilities of the saved reply to the figures worked out by hand', () => {
    const entries = parseCityEntries(saved.body)!
    expect(totals(entries)).toEqual({
      total: 8_268_905,
      counts: counts(510_994, 61_740, 3_252_243, 4_443_928),
      cities: 10,
    })
  })

  it('is all zeros for an empty list', () => {
    expect(totals([])).toEqual({ total: 0, counts: counts(0, 0, 0, 0), cities: 0 })
  })
})

describe('share', () => {
  it('is the percent of the whole', () => {
    expect(share(1, 4)).toBe(25)
    expect(share(3_252_243, 8_268_905)).toBeCloseTo(39.33, 2)
    expect(share(0, 10)).toBe(0)
    expect(share(10, 10)).toBe(100)
  })

  it('is 0 when the whole is 0', () => {
    expect(share(0, 0)).toBe(0)
    expect(share(5, 0)).toBe(0)
  })
})

describe('health', () => {
  const good = [okDay('2026-12-02', counts(1, 0, 2, 3))]

  it('is empty with no days', () => {
    expect(health(entryWith('a', [], { stale: true }))).toBe('empty')
  })

  it('is failed when the latest day is not ok, even if the feed is also stale', () => {
    expect(health(entryWith('a', [...good, failedDay('2026-12-03')]))).toBe('failed')
    expect(health(entryWith('a', [...good, failedDay('2026-12-03')], { stale: true }))).toBe('failed')
  })

  it('is stale when the entry says so and the latest day is ok', () => {
    expect(health(entryWith('a', good, { stale: true }))).toBe('stale')
  })

  it('is healthy otherwise', () => {
    expect(health(entryWith('a', good))).toBe('healthy')
  })

  it('reads all ten utilities of the saved reply as healthy', () => {
    expect(parseCityEntries(saved.body)!.map(health)).toEqual(Array(10).fill('healthy'))
  })
})

describe('unknownTrend', () => {
  it('lists the unknown counts of the ok days in day order, with the change', () => {
    const entry = entryWith('a', [
      okDay('2026-12-01', counts(0, 0, 100, 0)),
      failedDay('2026-12-02'),
      okDay('2026-12-03', counts(0, 0, 90, 10)),
      okDay('2026-12-04', counts(0, 0, 95, 5)),
    ])
    expect(unknownTrend(entry)).toEqual({ points: [100, 90, 95], firstDay: '2026-12-01', lastDay: '2026-12-04', change: -5 })
  })

  it('is null under two points', () => {
    expect(unknownTrend(entryWith('a', []))).toBeNull()
    expect(unknownTrend(entryWith('a', [okDay('2026-12-01', counts(0, 0, 1, 0))]))).toBeNull()
    expect(unknownTrend(entryWith('a', [okDay('2026-12-01', counts(0, 0, 1, 0)), failedDay('2026-12-02')]))).toBeNull()
  })

  it('reads Detroit in the saved reply as 17 days with unknown down by 357', () => {
    const detroit = parseCityEntries(saved.body)!.find((e) => e.key === 'detroit')!
    const trend = unknownTrend(detroit)
    expect(trend?.points).toHaveLength(17)
    expect(trend).toMatchObject({ firstDay: '2026-11-17', lastDay: '2026-12-03', change: -357 })
  })
})

describe('sortForPage', () => {
  it('orders the saved reply by unknown lines, largest first', () => {
    const sorted = sortForPage(parseCityEntries(saved.body)!)
    expect(sorted.map((e) => e.key)).toEqual([
      'nys', 'pittsburgh', 'dallas', 'philadelphia', 'detroit', 'stlouis', 'denver', 'norfolk', 'dc', 'akron',
    ])
  })

  it('puts entries with no count last and breaks ties by key', () => {
    const entries = [
      entryWith('zeta', [okDay('2026-12-01', counts(0, 0, 5, 0))]),
      entryWith('none', []),
      entryWith('alpha', [okDay('2026-12-01', counts(0, 0, 5, 0))]),
      entryWith('big', [okDay('2026-12-01', counts(0, 0, 50, 0))]),
      entryWith('bad', [failedDay('2026-12-01')]),
    ]
    expect(sortForPage(entries).map((e) => e.key)).toEqual(['big', 'alpha', 'zeta', 'bad', 'none'])
  })

  it('does not change the list it was given', () => {
    const entries = [entryWith('b', []), entryWith('a', [okDay('2026-12-01', counts(0, 0, 5, 0))])]
    sortForPage(entries)
    expect(entries.map((e) => e.key)).toEqual(['b', 'a'])
  })
})
