// Covers callApi on its own, with a fake fetch. It does not cover the shape of
// a reply (replySchemas), the tools that call callApi, or the Retry-After
// header over many generated values (retryAfter.property.test.ts).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CITIES_RESPONSE_CAP,
  CITIES_TIMEOUT_MS,
  LOOKUP_RESPONSE_CAP,
  LOOKUP_TIMEOUT_MS,
  callApi,
  type ApiRequest,
} from '../src/http.js'
import { countingBody, createFakeFetch, jsonResponse, never, reject, respond } from './support/fakeFetch.js'

const URL_UNDER_TEST = new URL('https://aavi.vercel.app/api/lookup')

function request(maxBytes: number, over: Partial<ApiRequest> = {}): ApiRequest {
  return { method: 'POST', url: URL_UNDER_TEST, body: '{"address":"x"}', timeoutMs: 1000, maxBytes, ...over }
}

// Valid JSON of exactly `bytes` bytes.
function jsonOfBytes(bytes: number): string {
  const text = `{"a":"${'x'.repeat(bytes - 8)}"}`
  expect(Buffer.byteLength(text)).toBe(bytes)
  return text
}

const FAILED = { kind: 'failed' }

describe('pinned constants', () => {
  it('holds the four limits from the requirements', () => {
    expect(LOOKUP_RESPONSE_CAP).toBe(65536)
    expect(CITIES_RESPONSE_CAP).toBe(262144)
    expect(LOOKUP_TIMEOUT_MS).toBe(45000)
    expect(CITIES_TIMEOUT_MS).toBe(20000)
  })
})

describe('request shape', () => {
  it('sends a POST with the two headers, the body, and manual redirects', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse('{"ok":1}'))])
    const out = await callApi(fake.fetch, request(1000))
    expect(out).toEqual({ kind: 'json', value: { ok: 1 } })
    expect(fake.calls).toEqual([
      {
        url: 'https://aavi.vercel.app/api/lookup',
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"address":"x"}',
        redirect: 'manual',
      },
    ])
  })

  it('sends a GET with the accept header only and no body', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse('[]'))])
    const url = new URL('https://aavi.vercel.app/api/cities')
    await callApi(fake.fetch, { method: 'GET', url, timeoutMs: 1000, maxBytes: 1000 })
    expect(fake.calls[0]).toMatchObject({ method: 'GET', headers: { accept: 'application/json' }, body: undefined })
  })
})

describe('failures give a plain failed outcome', () => {
  it('ends a request that never completes at the injected timeout', async () => {
    const fake = createFakeFetch([never()])
    const started = Date.now()
    const out = await callApi(fake.fetch, request(1000, { timeoutMs: 50 }))
    expect(out).toEqual(FAILED)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('ends a body that stalls after the headers at the injected timeout', async () => {
    const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => {}) }, { highWaterMark: 0 })
    const fake = createFakeFetch([respond(() => new Response(stalled, { status: 200 }))])
    const out = await callApi(fake.fetch, request(1000, { timeoutMs: 50 }))
    expect(out).toEqual(FAILED)
  })

  it('fails when the connection is refused', async () => {
    const fake = createFakeFetch([reject(new TypeError('fetch failed'))])
    expect(await callApi(fake.fetch, request(1000))).toEqual(FAILED)
  })

  it('states a wait of 30 for a 429 with Retry-After 30', async () => {
    const fake = createFakeFetch([respond(() => new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }))])
    expect(await callApi(fake.fetch, request(1000))).toEqual({ kind: 'failed', waitSeconds: 30 })
  })

  it('states no wait for a 429 without the header', async () => {
    const fake = createFakeFetch([respond(() => new Response('slow down', { status: 429 }))])
    const out = await callApi(fake.fetch, request(1000))
    expect(out).toEqual(FAILED)
    expect('waitSeconds' in out).toBe(false)
  })

  it('fails on a 500', async () => {
    const fake = createFakeFetch([respond(() => new Response('{"state":"answer"}', { status: 500 }))])
    expect(await callApi(fake.fetch, request(1000))).toEqual(FAILED)
  })

  it('does not follow a 302 and makes one request only', async () => {
    const fake = createFakeFetch([
      respond(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/api/lookup' } })),
      respond(() => jsonResponse('{"state":"answer"}')),
    ])
    expect(await callApi(fake.fetch, request(1000))).toEqual(FAILED)
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.redirect).toBe('manual')
  })

  it('fails on a 2 MB body', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse(jsonOfBytes(2 * 1024 * 1024)))])
    expect(await callApi(fake.fetch, request(CITIES_RESPONSE_CAP))).toEqual(FAILED)
  })

  it('fails on malformed JSON', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse('{"state":'))])
    expect(await callApi(fake.fetch, request(1000))).toEqual(FAILED)
  })

  it('fails on a body that is not valid UTF-8', async () => {
    const bytes = new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])
    const fake = createFakeFetch([respond(() => new Response(bytes, { status: 200 }))])
    expect(await callApi(fake.fetch, request(1000))).toEqual(FAILED)
  })
})

describe.each([
  ['LOOKUP_RESPONSE_CAP', LOOKUP_RESPONSE_CAP, 65536],
  ['CITIES_RESPONSE_CAP', CITIES_RESPONSE_CAP, 262144],
])('%s', (_name, cap, literal) => {
  it('is the pinned size', () => {
    expect(cap).toBe(literal)
  })

  it('reads a valid body of exactly the cap', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse(jsonOfBytes(cap)))])
    const out = await callApi(fake.fetch, request(cap))
    expect(out.kind).toBe('json')
  })

  it('fails on a body one byte over the cap', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse(jsonOfBytes(cap + 1)))])
    expect(await callApi(fake.fetch, request(cap))).toEqual(FAILED)
  })

  it('fails on a Content-Length over the cap without reading the body', async () => {
    const body = countingBody(new TextEncoder().encode('{"a":1}'))
    const fake = createFakeFetch([
      respond(() => new Response(body.stream, { status: 200, headers: { 'content-length': String(cap + 1) } })),
    ])
    expect(await callApi(fake.fetch, request(cap))).toEqual(FAILED)
    expect(body.reads()).toBe(0)
  })

  it('stops reading a streamed body that grows past the cap with no Content-Length', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(8192))
    let sent = 0
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          sent += chunk.byteLength
          controller.enqueue(chunk)
        },
      },
      { highWaterMark: 0 },
    )
    const fake = createFakeFetch([respond(() => new Response(stream, { status: 200 }))])
    expect(await callApi(fake.fetch, request(cap))).toEqual(FAILED)
    expect(sent).toBeLessThanOrEqual(cap + 2 * chunk.byteLength)
  })
})

describe('ten-city, 90-day cities body', () => {
  const recorded = JSON.parse(
    readFileSync(new URL('./fixtures/cities.all.json', import.meta.url), 'utf8'),
  ) as { cities: Array<{ days: unknown[] } & Record<string, unknown>> }

  function tenCityBody(): string {
    const template = recorded.cities[0]
    if (template === undefined || template.days.length === 0) throw new Error('fixture has no city with days')
    const days = Array.from({ length: 90 }, (_, i) => template.days[i % template.days.length])
    const cities = Array.from({ length: 10 }, (_, i) => ({ ...template, key: `city-${i}`, days }))
    return JSON.stringify({ ...recorded, cities })
  }

  it('is larger than the lookup cap and smaller than the cities cap', () => {
    const size = Buffer.byteLength(tenCityBody())
    expect(size).toBeGreaterThan(LOOKUP_RESPONSE_CAP)
    expect(size).toBeLessThan(CITIES_RESPONSE_CAP)
  })

  it('is read in full under the cities cap', async () => {
    const text = tenCityBody()
    const fake = createFakeFetch([respond(() => jsonResponse(text))])
    const out = await callApi(fake.fetch, request(CITIES_RESPONSE_CAP, { method: 'GET', body: undefined }))
    expect(out).toEqual({ kind: 'json', value: JSON.parse(text) })
  })

  it('fails under the lookup cap', async () => {
    const text = tenCityBody()
    const fake = createFakeFetch([respond(() => jsonResponse(text))])
    expect(await callApi(fake.fetch, request(LOOKUP_RESPONSE_CAP, { method: 'GET', body: undefined }))).toEqual(FAILED)
  })
})
