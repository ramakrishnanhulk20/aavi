import { parseLookupReply } from './lookupReply'
import type { ParsedReply } from './types'

export const LOOKUP_TIMEOUT_MS = 35_000

// The address travels in the request body only. It is never put in the URL, in storage or in a log.
export async function lookup(address: string, confirm?: string): Promise<ParsedReply | { state: 'offline' }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const response = await fetch('/api/lookup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(confirm === undefined ? { address } : { address, confirm }),
      signal: controller.signal,
    })
    let json: unknown
    try {
      json = await response.json()
    } catch {
      // A timeout while the body is still arriving is a lost connection, not a misread reply.
      if (controller.signal.aborted) return { state: 'offline' }
      json = null
    }
    return parseLookupReply(response.status, response.headers.get('retry-after'), json)
  } catch {
    return { state: 'offline' }
  } finally {
    clearTimeout(timer)
  }
}
