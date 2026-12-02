export const LOOKUP_RESPONSE_CAP = 65536
export const CITIES_RESPONSE_CAP = 262144
export const LOOKUP_TIMEOUT_MS = 45_000
export const CITIES_TIMEOUT_MS = 20_000

export type ApiOutcome =
  | { kind: 'json'; value: unknown }
  | { kind: 'failed'; waitSeconds?: number }

export interface ApiRequest {
  method: 'GET' | 'POST'
  url: URL
  body?: string
  timeoutMs: number
  maxBytes: number
}

const FAILED: ApiOutcome = { kind: 'failed' }

function retryAfterSeconds(header: string | null): number | undefined {
  if (header === null || !/^\d{1,4}$/.test(header)) return undefined
  const n = Number(header)
  return n >= 1 && n <= 3600 ? n : undefined
}

async function dropBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // The body is being discarded, so a failed cancel changes nothing.
  }
}

async function readCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  if (response.body === null) return new Uint8Array(0)
  const reader = response.body.getReader()
  // The fetch signal may not reach a body stream from every fetch, so the
  // timeout is enforced here too and covers the whole read.
  const onAbort = () => {
    reader.cancel().catch(() => {})
  }
  if (signal.aborted) {
    onAbort()
    return null
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (signal.aborted) return null
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
    const out = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) {
      out.set(chunk, at)
      at += chunk.byteLength
    }
    return out
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

export async function callApi(fetchImpl: typeof fetch, req: ApiRequest): Promise<ApiOutcome> {
  try {
    const signal = AbortSignal.timeout(req.timeoutMs)
    const headers: Record<string, string> = { accept: 'application/json' }
    if (req.method === 'POST') headers['content-type'] = 'application/json'

    const response = await fetchImpl(req.url, {
      method: req.method,
      headers,
      body: req.body,
      redirect: 'manual',
      signal,
    })

    if (response.status < 200 || response.status > 299) {
      const waitSeconds =
        response.status === 429 ? retryAfterSeconds(response.headers.get('retry-after')) : undefined
      await dropBody(response)
      return waitSeconds === undefined ? FAILED : { kind: 'failed', waitSeconds }
    }

    const declared = response.headers.get('content-length')
    if (declared !== null && /^\d+$/.test(declared) && Number(declared) > req.maxBytes) {
      await dropBody(response)
      return FAILED
    }

    const bytes = await readCapped(response, req.maxBytes, signal)
    if (bytes === null) return FAILED

    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { kind: 'json', value: JSON.parse(text) as unknown }
  } catch {
    return FAILED
  }
}
