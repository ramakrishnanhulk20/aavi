// Does not cover: the live route, the sampler, or how the page shows a reply. It reads the shapes that
// app/api/check/route.ts sends, as scripts/prove-live.ts step 4 reads them, and nothing else.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  cityLabel,
  drawProblemText,
  parseCheckReply,
  parseCityList,
  recordDateSentence,
  utcClock,
} from '../src/site/accuracy/checkReply'

const GOOD = {
  source: 'detroit',
  asOf: { date: '2024-06-30', basis: 'record date' },
  rows: [
    {
      rowId: 'row-1',
      parts: {
        wholeLine: { raw: 'Unknown', class: 'unknown' },
        utilitySide: { raw: 'Copper', class: 'non-lead' },
        homeSide: { raw: 'Lead', class: 'lead' },
      },
      class: 'lead',
    },
    {
      rowId: 'row-2',
      parts: { utilitySide: { raw: '', class: null }, homeSide: { raw: 'Galvanized', class: 'galvanized-requiring-replacement' } },
      class: 'galvanized-requiring-replacement',
    },
  ],
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function withChange(change: (body: typeof GOOD) => void): unknown {
  const body = clone(GOOD)
  change(body)
  return body
}

describe('parseCheckReply: a good reply', () => {
  it('reads the source, the date and every row as the route sent them', () => {
    expect(parseCheckReply(200, GOOD)).toEqual({ kind: 'rows', source: 'detroit', asOf: GOOD.asOf, rows: GOOD.rows })
  })

  it('accepts both words for a date the utility does not give', () => {
    for (const asOf of ['date not published', 'date unavailable']) {
      const reply = parseCheckReply(200, withChange((b) => void ((b as { asOf: unknown }).asOf = asOf)))
      expect(reply.kind).toBe('rows')
    }
  })

  it('accepts five rows and no more', () => {
    const five = withChange((b) => void (b.rows = [1, 2, 3, 4, 5].map((n) => ({ ...clone(GOOD.rows[0]!), rowId: `row-${n}` }))))
    expect(parseCheckReply(200, five).kind).toBe('rows')
    const six = withChange((b) => void (b.rows = [1, 2, 3, 4, 5, 6].map((n) => ({ ...clone(GOOD.rows[0]!), rowId: `row-${n}` }))))
    expect(parseCheckReply(200, six)).toEqual({ kind: 'unreadable' })
  })

  it('reads a feed that gave no usable row as a feed that did not answer', () => {
    expect(parseCheckReply(200, withChange((b) => void (b.rows = [])))).toEqual({ kind: 'failed', state: 'source-unavailable' })
  })
})

describe('parseCheckReply: a failed read', () => {
  it('reads each of the two states the route sends', () => {
    expect(parseCheckReply(200, { state: 'source-unavailable' })).toEqual({ kind: 'failed', state: 'source-unavailable' })
    expect(parseCheckReply(200, { state: 'source-changed' })).toEqual({ kind: 'failed', state: 'source-changed' })
  })

  it('refuses a failure that carries anything else, or a state the route never sends', () => {
    expect(parseCheckReply(200, { state: 'source-changed', rows: [] })).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(200, { state: 'checked' })).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(200, { state: 'answer' })).toEqual({ kind: 'unreadable' })
  })
})

describe('parseCheckReply: a refusal', () => {
  const refused = { state: 'refused', reason: 'too-many-requests' }

  it('carries the wait from the Retry-After header when it is whole seconds', () => {
    expect(parseCheckReply(429, refused, '30')).toEqual({ kind: 'refused', retryAfterSeconds: 30 })
  })

  it('carries no wait when the header is missing or is not whole seconds', () => {
    expect(parseCheckReply(429, refused)).toEqual({ kind: 'refused', retryAfterSeconds: null })
    for (const header of ['0', '-3', '1.5', 'soon', '', 'Wed, 21 Oct 2026 07:28:00 GMT']) {
      expect(parseCheckReply(429, refused, header)).toEqual({ kind: 'refused', retryAfterSeconds: null })
    }
  })

  it('reads any refusal reason the route sends on a non-2xx status', () => {
    expect(parseCheckReply(400, { state: 'refused', reason: 'bad-source' })).toEqual({ kind: 'refused', retryAfterSeconds: null })
  })

  it('does not read a refusal that carries an extra key, a missing reason, or a 2xx status', () => {
    expect(parseCheckReply(429, { ...refused, rows: [] })).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(429, { state: 'refused' })).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(429, { state: 'refused', reason: 7 })).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(200, refused)).toEqual({ kind: 'unreadable' })
  })

  it('never reads rows from a non-2xx status', () => {
    expect(parseCheckReply(500, GOOD)).toEqual({ kind: 'unreadable' })
    expect(parseCheckReply(429, GOOD)).toEqual({ kind: 'unreadable' })
  })
})

describe('parseCheckReply: wrong shapes', () => {
  const unreadable = { kind: 'unreadable' }

  it('refuses a body that is not an object', () => {
    for (const body of [null, undefined, 'rows', 5, true, [], [GOOD]]) {
      expect(parseCheckReply(200, body)).toEqual(unreadable)
    }
  })

  it('refuses a missing, extra or renamed top-level key', () => {
    expect(parseCheckReply(200, withChange((b) => void delete (b as Partial<typeof GOOD>).rows))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void delete (b as Partial<typeof GOOD>).asOf))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void delete (b as Partial<typeof GOOD>).source))).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), count: 5 })).toEqual(unreadable)
  })

  it('refuses a source that is not text, or an asOf the route never sends', () => {
    expect(parseCheckReply(200, { ...clone(GOOD), source: 3 })).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), source: '' })).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), asOf: 'yesterday' })).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), asOf: { date: '2024-13-40', basis: 'record date' } })).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), asOf: { date: '2024-06-30', basis: 'a guess' } })).toEqual(unreadable)
  })

  it('refuses rows that are not a list', () => {
    expect(parseCheckReply(200, { ...clone(GOOD), rows: 'five' })).toEqual(unreadable)
    expect(parseCheckReply(200, { ...clone(GOOD), rows: { 0: GOOD.rows[0] } })).toEqual(unreadable)
  })

  it('refuses a row with an extra key, a missing key or a class that is not one of the four', () => {
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).address = '1 Main St')))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void delete (b.rows[0] as Partial<(typeof GOOD.rows)[0]>).parts))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).class = 'safe')))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).class = null)))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).rowId = ''))) ).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).rowId = 12)))).toEqual(unreadable)
  })

  it('refuses a row with no part, or a part name the route never sends', () => {
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as Record<string, unknown>).parts = {})))).toEqual(unreadable)
    expect(
      parseCheckReply(200, withChange((b) => void ((b.rows[0] as { parts: Record<string, unknown> }).parts.address = { raw: 'x', class: null }))),
    ).toEqual(unreadable)
  })

  it('refuses a part with an extra key, a raw value that is not text, or a class that is not one of the four', () => {
    type Parts = { parts: { wholeLine: Record<string, unknown> } }
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as unknown as Parts).parts.wholeLine.field = 'x')))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as unknown as Parts).parts.wholeLine.raw = null)))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as unknown as Parts).parts.wholeLine.raw = 4)))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void ((b.rows[0] as unknown as Parts).parts.wholeLine.class = 'Lead')))).toEqual(unreadable)
    expect(parseCheckReply(200, withChange((b) => void delete (b.rows[0] as unknown as Parts).parts.wholeLine.class))).toEqual(unreadable)
  })

  it('answers every input with one of the four kinds and never throws', () => {
    const kinds = ['rows', 'failed', 'refused', 'unreadable']
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 599 }), fc.anything(), fc.option(fc.string(), { nil: null }), (status, body, header) => {
        const reply = parseCheckReply(status, body, header)
        expect(kinds).toContain(reply.kind)
      }),
      { numRuns: 500 },
    )
  })

  it('never reads rows out of a body that is not the route shape', () => {
    fc.assert(
      fc.property(fc.anything(), (body) => {
        expect(parseCheckReply(200, body).kind).not.toBe('rows')
      }),
      { numRuns: 500 },
    )
  })
})

describe('parseCityList', () => {
  const body = {
    cities: [
      { key: 'detroit', name: 'Detroit Water and Sewerage Department', publisherPage: 'https://detroitmi.gov/LSLR', city: 'Detroit', state: 'MI', days: [] },
      { key: 'nys', name: 'NYS Department of Health', publisherPage: 'https://www.health.ny.gov/x', city: null, state: 'NY' },
    ],
  }

  it('keeps the key, the names and the publisher page, and ignores the other fields', () => {
    expect(parseCityList(body)).toEqual([
      { key: 'detroit', name: 'Detroit Water and Sewerage Department', city: 'Detroit', publisherPage: 'https://detroitmi.gov/LSLR' },
      { key: 'nys', name: 'NYS Department of Health', city: null, publisherPage: 'https://www.health.ny.gov/x' },
    ])
  })

  it('returns null for a body that is not a list of named cities with an https page', () => {
    expect(parseCityList(null)).toBeNull()
    expect(parseCityList({})).toBeNull()
    expect(parseCityList({ cities: 'x' })).toBeNull()
    expect(parseCityList({ cities: [] })).toBeNull()
    expect(parseCityList({ cities: [{ ...body.cities[0], key: '' }] })).toBeNull()
    expect(parseCityList({ cities: [{ ...body.cities[0], name: '' }] })).toBeNull()
    expect(parseCityList({ cities: [{ ...body.cities[0], city: 4 }] })).toBeNull()
    expect(parseCityList({ cities: [{ ...body.cities[0], publisherPage: 'http://detroitmi.gov' }] })).toBeNull()
    expect(parseCityList({ cities: [{ ...body.cities[0], publisherPage: '' }] })).toBeNull()
  })
})

describe('recordDateSentence and utcClock', () => {
  it('names the date the way the answer card does, by what it is the date of', () => {
    expect(recordDateSentence('Detroit', { date: '2024-06-30', basis: 'record date' })).toBe('Detroit, record date Jun 30, 2024.')
    expect(recordDateSentence('Detroit', { date: '2024-06-30', basis: 'layer last edited' })).toBe('Detroit, map layer last edited Jun 30, 2024.')
    expect(recordDateSentence('Detroit', { date: '2024-06-30', basis: 'dataset last updated' })).toBe('Detroit, dataset last updated Jun 30, 2024.')
    expect(recordDateSentence('Detroit', 'date not published')).toBe('Detroit, date not published.')
    expect(recordDateSentence('Detroit', 'date unavailable')).toBe('Detroit, date unavailable.')
  })

  it('prints a time as HH:MM in UTC', () => {
    expect(utcClock(Date.UTC(2026, 11, 3, 9, 5, 59))).toBe('09:05')
    expect(utcClock(Date.UTC(2026, 11, 3, 23, 59, 0))).toBe('23:59')
    expect(utcClock(Date.UTC(2026, 0, 1, 0, 0, 0))).toBe('00:00')
  })
})

describe('cityLabel and drawProblemText', () => {
  it('names a utility by its city, else by its own name', () => {
    expect(cityLabel({ key: 'detroit', name: 'Detroit Water', city: 'Detroit', publisherPage: 'https://x.example' })).toBe('Detroit')
    expect(cityLabel({ key: 'nys', name: 'NYS Health', city: null, publisherPage: 'https://x.example' })).toBe('NYS Health')
  })

  it('words each failure the way the page shows it', () => {
    expect(drawProblemText('Denver', { kind: 'failed', state: 'source-unavailable' })).toBe(
      'The Denver feed did not answer in time. Try again, or pick another utility.',
    )
    expect(drawProblemText('Denver', { kind: 'failed', state: 'source-changed' })).toBe(
      'The Denver feed changed shape, so Aavi stops reading it until a person checks the change. Pick another utility to draw from.',
    )
    expect(drawProblemText('Denver', { kind: 'refused', retryAfterSeconds: 42 })).toBe('Too many draws from this browser. Try again in 42 seconds.')
    expect(drawProblemText('Denver', { kind: 'refused', retryAfterSeconds: 1 })).toBe('Too many draws from this browser. Try again in 1 second.')
    expect(drawProblemText('Denver', { kind: 'refused', retryAfterSeconds: null })).toBe('Too many draws from this browser. Try again in a minute.')
    expect(drawProblemText('Denver', { kind: 'unreadable' })).toBe('No reply came back. Check your connection and try again.')
  })
})

// Opt-in: asks the running site for a real draw from Detroit's feed. Skipped unless LIVE=1, so a normal run
// never touches a city's server. LIVE_BASE names another origin than the local dev server.
describe.skipIf(process.env.LIVE !== '1')('a real draw', () => {
  it('reads five rows from the live check route', async () => {
    const base = process.env.LIVE_BASE ?? 'http://localhost:3000'
    const response = await fetch(`${base}/api/check?source=detroit`, { headers: { accept: 'application/json' } })
    const reply = parseCheckReply(response.status, await response.json(), response.headers.get('retry-after'))
    expect(reply.kind).toBe('rows')
    if (reply.kind !== 'rows') return
    expect(reply.source).toBe('detroit')
    expect(reply.rows).toHaveLength(5)
  }, 60_000)
})
