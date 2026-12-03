// Does not cover: a real network or the live routes. Count and cities replies are the saved live files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lookup } from '../src/client/lookup'
import { networkSource, parseCitiesBody, parseCountBody } from '../src/client/networkSource'
import { readLiveByName } from './helpers/liveFixtures'

vi.mock('../src/client/lookup', () => ({
  lookup: vi.fn(async () => ({ state: 'address-not-found' })),
}))

const count = readLiveByName('count')
const cities = readLiveByName('cities')

const urls: string[] = []
const inits: RequestInit[] = []

function serve(reply: (url: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init: RequestInit = {}) => {
      urls.push(String(url))
      inits.push(init)
      return reply(String(url))
    }),
  )
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

beforeEach(() => {
  urls.length = 0
  inits.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('networkSource.count', () => {
  it('GETs /api/count and gives the saved body back', async () => {
    serve(() => json(200, count.body))
    expect(await networkSource.count()).toEqual(count.body)
    expect(urls).toEqual(['/api/count'])
    expect(inits[0]?.method ?? 'GET').toBe('GET')
    expect(inits[0]?.body).toBeUndefined()
  })

  it('rejects on a status that is not 200', async () => {
    serve(() => json(503, { state: 'source-unavailable' }))
    await expect(networkSource.count()).rejects.toThrow()
  })

  it('rejects on the non-answer body the route sends with 200', async () => {
    serve(() => json(200, { state: 'source-changed' }))
    await expect(networkSource.count()).rejects.toThrow()
  })

  it('rejects when a count is missing or the total is not a whole number above zero', async () => {
    const body = count.body as { counts: Record<string, number> }
    const { unknown: _dropped, ...withoutUnknown } = body.counts
    for (const bad of [
      { ...body, counts: withoutUnknown },
      { ...body, total: 0 },
      { ...body, total: '253960' },
      { ...body, askedAt: 'today' },
      { ...body, asOf: 'recently' },
      { ...body, counts: { ...body.counts, unknown: -1 } },
    ]) {
      serve(() => json(200, bad))
      await expect(networkSource.count()).rejects.toThrow()
    }
  })

  it('rejects when the body is not JSON', async () => {
    serve(() => new Response('<html>', { status: 200 }))
    await expect(networkSource.count()).rejects.toThrow()
  })

  it('rejects when fetch throws', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down')
      }),
    )
    await expect(networkSource.count()).rejects.toThrow()
  })
})

describe('networkSource.cities', () => {
  it('GETs /api/cities and keeps each key, name and city', async () => {
    serve(() => json(200, cities.body))
    const saved = (cities.body as { cities: { key: string; name: string; city: string | null }[] }).cities
    expect(await networkSource.cities()).toEqual({ cities: saved.map((c) => ({ key: c.key, name: c.name, city: c.city })) })
    expect(urls).toEqual(['/api/cities'])
  })

  it('rejects on a status that is not 200', async () => {
    serve(() => json(503, { state: 'store-unavailable' }))
    await expect(networkSource.cities()).rejects.toThrow()
  })

  it('rejects when cities is not a list of named entries', async () => {
    for (const bad of [
      {},
      { cities: 'none' },
      { cities: [{ key: 'detroit' }] },
      { cities: [{ key: 'detroit', name: 7 }] },
      { cities: [{ key: 'detroit', name: 'Detroit Water', city: 7 }] },
      { cities: [null] },
    ]) {
      serve(() => json(200, bad))
      await expect(networkSource.cities()).rejects.toThrow()
    }
  })
})

describe('networkSource.lookup', () => {
  it('hands the address and the choice to lookup.ts and returns its result', async () => {
    const result = await networkSource.lookup('99999 Nowhere Rd, Detroit, MI 48226', 'A CHOICE')
    expect(lookup).toHaveBeenCalledWith('99999 Nowhere Rd, Detroit, MI 48226', 'A CHOICE')
    expect(result).toEqual({ state: 'address-not-found' })
  })
})

describe('the body checks on their own', () => {
  it('accept the saved live files', () => {
    expect(parseCountBody(count.body)).toEqual(count.body)
    expect(parseCitiesBody(cities.body)?.cities).toHaveLength((cities.body as { cities: unknown[] }).cities.length)
  })

  it('give null for anything else', () => {
    for (const bad of [null, undefined, 7, 'x', [], {}]) {
      expect(parseCountBody(bad)).toBeNull()
      expect(parseCitiesBody(bad)).toBeNull()
    }
  })
})
