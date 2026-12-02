// Does not cover: how a reply is mapped to a result, the size caps, timeouts,
// or the stdio transport. It only checks what leaves the server: the URL, the
// method, the headers and the body, and that refused input sends nothing.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../src/server.js'
import { CITY_KEYS } from '../src/cityKeys.js'
import { createFakeFetch, jsonResponse, respond, type RecordedCall } from './support/fakeFetch.js'

const NUM_RUNS = 200
const LOOKUP_URL = 'https://aavi.vercel.app/api/lookup'
const CITIES_URL = 'https://aavi.vercel.app/api/cities'
const ENUM: readonly string[] = [...CITY_KEYS, 'all']

// Every call gets a reply that maps to a plain non-answer or a state.
// The reply does not matter here, only the recorded request does.
async function drive(tool: string, args: unknown): Promise<RecordedCall[]> {
  const fake = createFakeFetch([
    respond(() => jsonResponse('{"state":"address-not-found"}')),
    respond(() => jsonResponse('{"cities":[]}')),
    respond(() => jsonResponse('{}')),
  ])
  const server = createServer({ fetch: fake.fetch })
  const client = new Client({ name: 'test', version: '0.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  try {
    await client.callTool({ name: tool, arguments: args as Record<string, unknown> })
  } catch {
    // A refusal may arrive as a thrown protocol error. The recorded calls are the evidence.
  } finally {
    await client.close()
  }
  return fake.calls
}

const validAddress = fc.string({ minLength: 1, maxLength: 100 })
const validConfirm = fc.string({ minLength: 1, maxLength: 200 })
const validLookup = fc
  .record({ address: validAddress, confirm: fc.option(validConfirm, { nil: undefined }) }, { requiredKeys: ['address'] })
  .map((r) => (r.confirm === undefined ? { address: r.address } : { address: r.address, confirm: r.confirm }))

const nonString = fc.oneof(
  fc.integer(),
  fc.double({ noNaN: true }),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string(), { maxLength: 3 }),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.string({ maxLength: 4 }), { maxKeys: 2 }),
)

const extraKey = fc.constantFrom('extra', 'x', 'url', 'host', 'constructor', '__proto__', 'Address', 'confirm2')

// A computed "__proto__" key sets the prototype. defineProperty makes the own key that JSON.parse makes.
function withKey(base: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  const out = { ...base }
  Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
  return out
}

const invalidLookup: fc.Arbitrary<unknown> = fc.oneof(
  fc.record({ address: fc.constant('') }),
  fc.integer({ min: 101, max: 400 }).map((n) => ({ address: 'a'.repeat(n) })),
  validAddress.map((address) => ({ address, confirm: '' })),
  fc.tuple(validAddress, fc.integer({ min: 201, max: 600 })).map(([address, n]) => ({ address, confirm: 'c'.repeat(n) })),
  nonString.map((address) => ({ address })),
  fc.tuple(validAddress, nonString).map(([address, confirm]) => ({ address, confirm })),
  fc.tuple(validAddress, extraKey, fc.jsonValue()).map(([address, k, v]) => withKey({ address }, k, v)),
  validConfirm.map((confirm) => ({ confirm })),
  fc.constant({}),
)

const validStats = fc.constantFrom(...ENUM).map((city) => ({ city }))

const badCity = fc.oneof(
  fc.constantFrom(
    '',
    '../x',
    '../../etc/passwd',
    'detroit&x=1',
    'detroit?x=1',
    'detroit/',
    ' detroit',
    'DETROIT',
    'All',
    'ALL',
    '__proto__',
    'constructor',
    'toString',
  ),
  fc.string({ maxLength: 20 }).filter((s) => !ENUM.includes(s)),
  fc.constantFrom(...CITY_KEYS).chain((k) => fc.string({ minLength: 1, maxLength: 6 }).map((s) => k + s)),
)

const invalidStats: fc.Arbitrary<unknown> = fc.oneof(
  badCity.map((city) => ({ city })),
  nonString.map((city) => ({ city })),
  fc.tuple(fc.constantFrom(...ENUM), extraKey, fc.jsonValue()).map(([city, k, v]) => withKey({ city }, k, v)),
  fc.constant({}),
)

function checkCall(tool: 'lookup_address' | 'city_stats', call: RecordedCall): void {
  if (tool === 'lookup_address') {
    expect(call.url).toBe(LOOKUP_URL)
    expect(call.method).toBe('POST')
    return
  }
  expect(call.method).toBe('GET')
  expect(call.url === CITIES_URL || call.url.startsWith(`${CITIES_URL}?`)).toBe(true)
  const url = new URL(call.url)
  expect(url.origin + url.pathname).toBe(CITIES_URL)
  expect(url.hash).toBe('')
  if (url.search !== '') {
    const keys = [...url.searchParams.keys()]
    expect(keys).toEqual(['source'])
    expect(CITY_KEYS as readonly string[]).toContain(url.searchParams.get('source'))
    expect(url.search).toBe(`?source=${url.searchParams.get('source')}`)
  }
}

describe('request properties', () => {
  it('P8: every request goes to one of the two fixed URLs with the right method', async () => {
    // Validates: Requirements 4.3, 7.3, 7.4, 11.1, 11.2, 11.3
    const input = fc.oneof(
      fc.oneof(validLookup, invalidLookup).map((args) => ({ tool: 'lookup_address' as const, args })),
      fc.oneof(validStats, invalidStats).map((args) => ({ tool: 'city_stats' as const, args })),
    )
    await fc.assert(
      fc.asyncProperty(input, async ({ tool, args }) => {
        const calls = await drive(tool, args)
        expect(calls.length).toBeLessThanOrEqual(1)
        for (const call of calls) checkCall(tool, call)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('P8: a valid city_stats key puts only source=<key> in the query, and all puts none', async () => {
    // Validates: Requirements 7.3, 7.4, 11.3
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ENUM), async (city) => {
        const calls = await drive('city_stats', { city })
        expect(calls).toHaveLength(1)
        expect(calls[0]!.url).toBe(city === 'all' ? CITIES_URL : `${CITIES_URL}?source=${city}`)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('P9: lookup input outside the limits is refused with zero requests', async () => {
    // Validates: Requirements 4.2
    await fc.assert(
      fc.asyncProperty(invalidLookup, async (args) => {
        expect(await drive('lookup_address', args)).toHaveLength(0)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('P9: city_stats input outside the enum is refused with zero requests', async () => {
    // Validates: Requirements 7.2
    await fc.assert(
      fc.asyncProperty(invalidStats, async (args) => {
        expect(await drive('city_stats', args)).toHaveLength(0)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('P10: the body is exactly the caller fields and the headers are exactly accept and content-type', async () => {
    // Validates: Requirements 4.3, 4.4, 4.5, 4.6
    await fc.assert(
      fc.asyncProperty(validLookup, async (args) => {
        const calls = await drive('lookup_address', args)
        expect(calls).toHaveLength(1)
        const call = calls[0]!
        expect(call.body).toBeDefined()
        const body = JSON.parse(call.body!) as Record<string, unknown>
        expect(body).toEqual(args)
        expect(Object.keys(body).sort()).toEqual(Object.keys(args).sort())
        expect('confirm' in body).toBe('confirm' in args)
        expect(Object.keys(call.headers).sort()).toEqual(['accept', 'content-type'])
        expect(call.headers['accept']).toBe('application/json')
        expect(call.headers['content-type']).toBe('application/json')
        expect(call.url).not.toContain('?')
        expect(call.redirect).toBe('manual')
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('P10: a city_stats GET has the accept header only and no body', async () => {
    // Validates: Requirements 7.10
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ENUM), async (city) => {
        const calls = await drive('city_stats', { city })
        expect(calls).toHaveLength(1)
        expect(Object.keys(calls[0]!.headers)).toEqual(['accept'])
        expect(calls[0]!.body).toBeUndefined()
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
