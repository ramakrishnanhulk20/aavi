import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface Fixture {
  name: string
  savedAt: string
  request: { method: string; path: string; address?: string; confirm?: string }
  status: number
  retryAfter?: string
  body: unknown
}

export interface FixtureSet {
  fixtures: Fixture[]
  newestSavedAt: string | null
}

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readRequest(value: unknown): Fixture['request'] | null {
  if (!isFields(value)) return null
  const { method, path, address, confirm } = value
  if (typeof method !== 'string' || typeof path !== 'string') return null
  if (address !== undefined && typeof address !== 'string') return null
  if (confirm !== undefined && typeof confirm !== 'string') return null
  return {
    method,
    path,
    ...(address === undefined ? {} : { address }),
    ...(confirm === undefined ? {} : { confirm }),
  }
}

// A file that does not read as a whole saved reply is left out, so the Lab never shows half of one.
function readFixture(name: string, text: string): Fixture | null {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  if (!isFields(json)) return null
  const { savedAt, status, retryAfter, body } = json
  if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) return null
  const request = readRequest(json.request)
  if (request === null) return null
  if (typeof status !== 'number' || !Number.isInteger(status)) return null
  if (body === undefined) return null
  if (retryAfter !== undefined && typeof retryAfter !== 'string') return null
  return { name, savedAt, request, status, ...(retryAfter === undefined ? {} : { retryAfter }), body }
}

export function loadFixtures(dir: string): FixtureSet {
  let files: string[]
  try {
    files = readdirSync(dir).filter((file) => file.endsWith('.json')).sort()
  } catch {
    return { fixtures: [], newestSavedAt: null }
  }
  const fixtures: Fixture[] = []
  for (const file of files) {
    let text: string
    try {
      text = readFileSync(join(dir, file), 'utf8')
    } catch {
      continue
    }
    const fixture = readFixture(file.slice(0, -'.json'.length), text)
    if (fixture !== null) fixtures.push(fixture)
  }
  let newestSavedAt: string | null = null
  for (const { savedAt } of fixtures) {
    if (newestSavedAt === null || Date.parse(savedAt) > Date.parse(newestSavedAt)) newestSavedAt = savedAt
  }
  return { fixtures, newestSavedAt }
}
