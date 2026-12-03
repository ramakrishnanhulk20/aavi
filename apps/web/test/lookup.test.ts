// Does not cover: a real network, a real server's replies, or what the parser makes of a reply
// (the parser is replaced here and has its own tests).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lookup } from '../src/client/lookup'
import { parseLookupReply } from '../src/client/lookupReply'

vi.mock('../src/client/lookupReply', () => ({
  parseLookupReply: vi.fn(() => ({ state: 'source-unavailable' })),
}))

interface Recorded {
  url: unknown
  init: RequestInit
}

const calls: Recorded[] = []

function replyWith(response: () => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init: RequestInit = {}) => {
      calls.push({ url, init })
      return response()
    }),
  )
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

const storageSpy = () => ({ setItem: vi.fn(), getItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn() })
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const

beforeEach(() => {
  calls.length = 0
  vi.mocked(parseLookupReply).mockClear()
  vi.stubGlobal('localStorage', storageSpy())
  vi.stubGlobal('sessionStorage', storageSpy())
  for (const method of CONSOLE_METHODS) vi.spyOn(console, method).mockImplementation(() => undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('lookup', () => {
  it('posts the address as JSON to /api/lookup', async () => {
    replyWith(() => json(200, { state: 'address-not-found' }))
    await lookup('99999 Nowhere Rd, Detroit, MI 48226')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('/api/lookup')
    expect(calls[0]?.init.method).toBe('POST')
    expect(new Headers(calls[0]?.init.headers).get('content-type')).toBe('application/json')
    expect(calls[0]?.init.body).toBe('{"address":"99999 Nowhere Rd, Detroit, MI 48226"}')
  })

  it('sends confirm as the exact choice text', async () => {
    replyWith(() => json(200, { state: 'address-not-found' }))
    await lookup('1200 Market St, St. Louis, MO 63103', '1200 MARKET ST, SAINT LOUIS, MO, 63103')
    expect(calls[0]?.init.body).toBe(
      '{"address":"1200 Market St, St. Louis, MO 63103","confirm":"1200 MARKET ST, SAINT LOUIS, MO, 63103"}',
    )
  })

  it('keeps the address out of the URL', async () => {
    replyWith(() => json(200, { state: 'address-not-found' }))
    await lookup('99999 Nowhere Rd, Detroit, MI 48226', 'ANY CHOICE')
    expect(String(calls[0]?.url)).toBe('/api/lookup')
    expect(String(calls[0]?.url)).not.toMatch(/[?#]/)
  })

  it('writes nothing to storage and nothing to the console', async () => {
    replyWith(() => json(200, { state: 'address-not-found' }))
    await lookup('99999 Nowhere Rd, Detroit, MI 48226')
    for (const store of [localStorage, sessionStorage]) {
      expect(store.setItem).not.toHaveBeenCalled()
      expect(store.getItem).not.toHaveBeenCalled()
    }
    for (const method of CONSOLE_METHODS) expect(console[method]).not.toHaveBeenCalled()
  })

  it('hands the status, the Retry-After header and the JSON to the parser and returns its result', async () => {
    replyWith(() => json(429, { state: 'refused', reason: 'too-many-requests' }, { 'retry-after': '30' }))
    vi.mocked(parseLookupReply).mockReturnValueOnce({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 })
    const result = await lookup('99999 Nowhere Rd, Detroit, MI 48226')
    expect(parseLookupReply).toHaveBeenCalledTimes(1)
    expect(parseLookupReply).toHaveBeenCalledWith(429, '30', { state: 'refused', reason: 'too-many-requests' })
    expect(result).toEqual({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 })
  })

  it('hands the parser null when the body is not JSON, and a null header when there is none', async () => {
    replyWith(() => new Response('<html>busy</html>', { status: 502 }))
    await lookup('99999 Nowhere Rd, Detroit, MI 48226')
    expect(parseLookupReply).toHaveBeenCalledWith(502, null, null)
  })

  it('gives offline when fetch throws, and does not call the parser', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down')
      }),
    )
    expect(await lookup('99999 Nowhere Rd, Detroit, MI 48226')).toEqual({ state: 'offline' })
    expect(parseLookupReply).not.toHaveBeenCalled()
  })

  it('ends the call at 35 000 ms and gives offline', async () => {
    vi.useFakeTimers()
    let aborted = false
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: unknown, init: RequestInit = {}) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              aborted = true
              reject(new DOMException('aborted', 'AbortError'))
            })
          }),
      ),
    )
    let settled: unknown = 'pending'
    const pending = lookup('99999 Nowhere Rd, Detroit, MI 48226').then((value) => {
      settled = value
    })
    await vi.advanceTimersByTimeAsync(34_999)
    expect(aborted).toBe(false)
    expect(settled).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(aborted).toBe(true)
    expect(settled).toEqual({ state: 'offline' })
  })

  it('gives offline when the timeout lands while the body is still arriving', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit = {}) => ({
        status: 200,
        headers: new Headers(),
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      })),
    )
    const pending = lookup('99999 Nowhere Rd, Detroit, MI 48226')
    await vi.advanceTimersByTimeAsync(35_000)
    expect(await pending).toEqual({ state: 'offline' })
    expect(parseLookupReply).not.toHaveBeenCalled()
  })
})
