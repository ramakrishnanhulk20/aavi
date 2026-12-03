// Does not cover: the live site's real replies, the real clock, or writing to the real disk.
// Every call goes to a scripted fetch and an in-memory writer.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEFAULT_ORIGIN, WAIT_MS, checkOrigin, readEntries, saveFixtures } from '../scripts/save-fixtures.mjs'

const here = dirname(fileURLToPath(import.meta.url))

interface Entry {
  name: string
  address: string
  building: string
}

// The names of item 3 of the brief, in its order.
const NAMES = [
  'lead-detroit-store',
  'unknown-detroit-library',
  'unknown-detroit-caymc',
  'unknown-buffalo-cityhall',
  'split-akron-cityhall',
  'stlouis-cityhall',
  'nonlead-norfolk-cityhall',
  'nonlead-dc-wilson',
  'nonlead-philadelphia-msb',
  'nomatch-denver-cityhall',
  'sf-cityhall',
  'notfound-detroit',
  'galvanized-detroit-alumni-house',
  'more-than-one-philadelphia-carpenter',
]

// Read by the test itself, never through the script.
const onDisk = JSON.parse(readFileSync(join(here, '..', 'scripts', 'fixture-entries.json'), 'utf8')) as {
  entries: Entry[]
}

interface Call {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

type Scripted = { status: number; body: unknown; retryAfter?: string }

function harness(reply: (call: Call, index: number) => Scripted) {
  const calls: Call[] = []
  const files = new Map<string, unknown>()
  const waits: number[] = []
  const lines: string[] = []
  const order: string[] = []
  const fetch = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const call: Call = {
      url,
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    }
    calls.push(call)
    order.push(`call ${call.method} ${new URL(url).pathname}`)
    const scripted = reply(call, calls.length - 1)
    return {
      status: scripted.status,
      headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (scripted.retryAfter ?? null) : null) },
      json: async () => scripted.body,
    }
  }
  return {
    calls,
    files,
    waits,
    lines,
    order,
    deps: {
      fetch,
      writeFile: async (name: string, text: string) => {
        files.set(name, JSON.parse(text))
      },
      sleep: async (ms: number) => {
        waits.push(ms)
        order.push(`wait ${ms}`)
      },
      print: (line: string) => lines.push(line),
      now: () => new Date('2026-12-04T00:00:00.000Z'),
    },
  }
}

const plainReply = (call: Call): Scripted => {
  const path = new URL(call.url).pathname
  if (path === '/api/count') return { status: 200, body: { source: 'detroit', total: 3 } }
  if (path === '/api/cities') return { status: 200, body: { cities: [] } }
  return { status: 200, body: { state: 'no-exact-match' } }
}

describe('fixture saver settings', () => {
  it('defaults to the live site and waits 7 seconds between calls', () => {
    expect(DEFAULT_ORIGIN).toBe('https://aavi.vercel.app')
    expect(WAIT_MS).toBe(7000)
  })

  it('refuses an origin that does not start with https://', () => {
    for (const origin of ['http://aavi.vercel.app', 'aavi.vercel.app', 'ftp://x', '', 'HTTPS//x', 'http://localhost:3000']) {
      expect(() => checkOrigin(origin), origin).toThrow()
    }
    expect(checkOrigin('https://aavi.vercel.app')).toBe('https://aavi.vercel.app')
    expect(checkOrigin('https://aavi.vercel.app/')).toBe('https://aavi.vercel.app')
  })

  it('reads the fourteen entries of the data file in the order of item 3', () => {
    const entries = readEntries() as Entry[]
    expect(entries.map((e) => e.name)).toEqual(NAMES)
    expect(entries).toEqual(onDisk.entries)
  })
})

describe('fixture saver run', () => {
  it('posts each entry in order with its address, as JSON, with no Origin header', async () => {
    const h = harness(plainReply)
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: onDisk.entries, ...h.deps })
    const posts = h.calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.url)).toEqual(NAMES.map(() => 'https://aavi.vercel.app/api/lookup'))
    expect(posts.map((c) => c.body)).toEqual(onDisk.entries.map((e) => ({ address: e.address })))
    for (const call of h.calls) {
      const names = Object.keys(call.headers).map((n) => n.toLowerCase())
      expect(names).not.toContain('origin')
    }
    for (const call of posts) expect(call.headers['content-type']).toBe('application/json')
  })

  it('waits 7 seconds between lookups and never before the first', async () => {
    const h = harness(plainReply)
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: onDisk.entries.slice(0, 3), ...h.deps })
    expect(h.order).toEqual([
      'call POST /api/lookup',
      'wait 7000',
      'call POST /api/lookup',
      'wait 7000',
      'call POST /api/lookup',
      'call GET /api/count',
      'call GET /api/cities',
    ])
  })

  it('saves each reply in the file shape, with no header other than Retry-After', async () => {
    const h = harness(plainReply)
    const [first] = onDisk.entries as [Entry]
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: [first], ...h.deps })
    expect(h.files.get(`${first.name}.json`)).toEqual({
      savedAt: '2026-12-04T00:00:00.000Z',
      request: { method: 'POST', path: '/api/lookup', address: first.address },
      status: 200,
      body: { state: 'no-exact-match' },
    })
    expect(h.files.get('count.json')).toEqual({
      savedAt: '2026-12-04T00:00:00.000Z',
      request: { method: 'GET', path: '/api/count' },
      status: 200,
      body: { source: 'detroit', total: 3 },
    })
    expect(h.files.get('cities.json')).toEqual({
      savedAt: '2026-12-04T00:00:00.000Z',
      request: { method: 'GET', path: '/api/cities' },
      status: 200,
      body: { cities: [] },
    })
    expect([...h.files.keys()]).toEqual([`${first.name}.json`, 'count.json', 'cities.json'])
  })

  it.each(['confirm-address', 'more-than-one-address'])(
    'saves a %s reply, then posts again with the first choice and saves it as -confirmed',
    async (state) => {
      const choices = state === 'confirm-address' ? ['FIRST CHOICE'] : ['FIRST CHOICE', 'SECOND CHOICE']
      const h = harness((call) => {
        if (call.method !== 'POST') return plainReply(call)
        const body = call.body as { confirm?: string }
        return body.confirm === undefined
          ? { status: 200, body: { state, choices } }
          : { status: 200, body: { state: 'no-exact-match' } }
      })
      const [first] = onDisk.entries as [Entry]
      await saveFixtures({ origin: DEFAULT_ORIGIN, entries: [first], ...h.deps })
      const posts = h.calls.filter((c) => c.method === 'POST')
      expect(posts.map((c) => c.body)).toEqual([
        { address: first.address },
        { address: first.address, confirm: 'FIRST CHOICE' },
      ])
      expect(h.waits).toEqual([7000])
      expect(h.files.get(`${first.name}.json`)).toMatchObject({ body: { state, choices } })
      expect(h.files.get(`${first.name}-confirmed.json`)).toEqual({
        savedAt: '2026-12-04T00:00:00.000Z',
        request: { method: 'POST', path: '/api/lookup', address: first.address, confirm: 'FIRST CHOICE' },
        status: 200,
        body: { state: 'no-exact-match' },
      })
    },
  )

  it('waits the Retry-After seconds once on a 429 and retries once', async () => {
    let lookups = 0
    const h = harness((call) => {
      if (call.method !== 'POST') return plainReply(call)
      lookups += 1
      return lookups === 1
        ? { status: 429, body: { state: 'refused', reason: 'too-many-requests' }, retryAfter: '12' }
        : { status: 200, body: { state: 'address-not-found' } }
    })
    const [first] = onDisk.entries as [Entry]
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: [first], ...h.deps })
    expect(h.calls.filter((c) => c.method === 'POST')).toHaveLength(2)
    expect(h.waits).toEqual([12000])
    expect(h.files.get(`${first.name}.json`)).toMatchObject({ status: 200, body: { state: 'address-not-found' } })
  })

  it('saves the second 429 with its Retry-After and does not retry again', async () => {
    const h = harness((call) =>
      call.method === 'POST'
        ? { status: 429, body: { state: 'refused', reason: 'too-many-requests' }, retryAfter: '30' }
        : plainReply(call),
    )
    const [first] = onDisk.entries as [Entry]
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: [first], ...h.deps })
    expect(h.calls.filter((c) => c.method === 'POST')).toHaveLength(2)
    expect(h.files.get(`${first.name}.json`)).toEqual({
      savedAt: '2026-12-04T00:00:00.000Z',
      request: { method: 'POST', path: '/api/lookup', address: first.address },
      status: 429,
      retryAfter: '30',
      body: { state: 'refused', reason: 'too-many-requests' },
    })
  })

  it('prints one line per file with the name, the status and the state, and never an address', async () => {
    const h = harness(plainReply)
    const two = onDisk.entries.slice(0, 2)
    await saveFixtures({ origin: DEFAULT_ORIGIN, entries: two, ...h.deps })
    expect(h.lines).toEqual([
      `${two[0]?.name} 200 no-exact-match`,
      `${two[1]?.name} 200 no-exact-match`,
      'count 200 none',
      'cities 200 none',
    ])
    for (const line of h.lines) for (const entry of two) expect(line).not.toContain(entry.address)
  })

  it('stops with an error when the site does not answer, and writes nothing for that call', async () => {
    const h = harness(plainReply)
    const failing = { ...h.deps, fetch: async () => Promise.reject(new Error('network down')) }
    const [first] = onDisk.entries as [Entry]
    await expect(saveFixtures({ origin: DEFAULT_ORIGIN, entries: [first], ...failing })).rejects.toThrow(/did not answer/)
    expect(h.files.size).toBe(0)
  })
})
