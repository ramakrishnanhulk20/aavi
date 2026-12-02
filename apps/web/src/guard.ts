import { specs } from '@aavi/sources'
import { refusal, type RouteName } from './response'

export const MAX_BODY_BYTES = 2048

export type GuardBody = { address?: string; confirm?: string }

export type GuardResult =
  | { ok: true; body?: GuardBody; source?: string }
  | { ok: false; response: Response }

const METHOD_FOR: Record<RouteName, 'GET' | 'POST'> = {
  lookup: 'POST',
  count: 'GET',
  cities: 'GET',
  check: 'GET',
}

const JSON_TYPE = /^application\/json(?:\s*;\s*charset=utf-8)?$/i
const BODY_KEYS = new Set(['address', 'confirm'])

// The value is captured raw, with no decoding. The registry lookup then decides between an
// unregistered key (bad-source) and a query of the wrong shape (bad-query).
const SOURCE_QUERY = /^\?source=([^&=?#]*)$/

function exactSourceQuery(search: string): string | null {
  return SOURCE_QUERY.exec(search)?.[1] ?? null
}

function refuse(reason: Parameters<typeof refusal>[0]): GuardResult {
  return { ok: false, response: refusal(reason) }
}

// The body is read in chunks and the read stops at the cap, so a large upload is never held in memory.
async function readCapped(request: Request): Promise<Uint8Array | null> {
  if (request.body === null) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      chunks.push(value)
    }
  } catch {
    return new Uint8Array(0)
  }
  const bytes = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

function parseBody(bytes: Uint8Array): GuardBody | null {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const body: GuardBody = {}
  for (const key of Object.keys(value)) {
    if (!BODY_KEYS.has(key)) return null
    const item = (value as Record<string, unknown>)[key]
    if (typeof item !== 'string') return null
    if (key === 'address') body.address = item
    else body.confirm = item
  }
  return body
}

// Runs first in every handler. It makes no upstream call and reads no Store (C44).
// A request with none of the browser headers (a script, the Kiro power) passes these checks.
export async function runGuard(request: Request, route: RouteName): Promise<GuardResult> {
  if (request.method !== METHOD_FOR[route]) return refuse('method')

  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') return refuse('cross-site')

  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return refuse('bad-query')
  }

  if (route === 'lookup') {
    const origin = request.headers.get('origin')
    if (origin !== null && origin !== url.origin) return refuse('origin')

    const contentType = request.headers.get('content-type')
    if (contentType === null || !JSON_TYPE.test(contentType.trim())) return refuse('content-type')

    const bytes = await readCapped(request)
    if (bytes === null) return refuse('too-large')
    const body = parseBody(bytes)
    if (body === null) return refuse('bad-body')
    return { ok: true, body }
  }

  // Only the raw query string is compared. A parsed form would let a repeated, reordered or
  // percent-encoded key reach the same answer under a different cache key (C50).
  const search = url.search
  if (route === 'count') {
    return search === '' ? { ok: true } : refuse('bad-query')
  }

  if (search === '') {
    return route === 'check' ? refuse('bad-source') : { ok: true }
  }
  const source = exactSourceQuery(search)
  if (source === null) return refuse('bad-query')
  if (!specs.has(source)) return refuse('bad-source')
  return { ok: true, source }
}
