// Reads the saved live replies from test/fixtures/live. It builds nothing and calls no product code.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const LIVE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'live')

export interface SavedReply {
  name: string
  savedAt: string
  request: { method: string; path: string; address?: string; confirm?: string }
  status: number
  retryAfter?: string
  body: unknown
}

export function readLive(): SavedReply[] {
  return readdirSync(LIVE_DIR)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      name: file.slice(0, -'.json'.length),
      ...(JSON.parse(readFileSync(join(LIVE_DIR, file), 'utf8')) as Omit<SavedReply, 'name'>),
    }))
}

export function readLiveLookups(): SavedReply[] {
  return readLive().filter((f) => f.request.path === '/api/lookup')
}

export function readLiveByName(name: string): SavedReply {
  const found = readLive().find((f) => f.name === name)
  if (found === undefined) throw new Error(`no saved reply named ${name}`)
  return found
}

export function stateOf(body: unknown): string {
  return (body as { state: string }).state
}
