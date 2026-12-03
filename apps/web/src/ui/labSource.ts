import { parseLookupReply } from '../client/lookupReply'
import { parseCitiesBody, parseCountBody } from '../client/networkSource'
import type { CitiesBody, CountBody, DataSource, LookupOutcome } from '../client/types'
import type { FixtureSet } from './loadFixtures'

export type FixedName =
  | 'fixed-source-unavailable'
  | 'fixed-source-changed'
  | 'fixed-could-not-confirm-unique-match'
  | 'fixed-refused-too-many-requests'

export interface FixedBody {
  name: FixedName
  label: string
  status: number
  body: { state: string; reason?: string }
}

// The route's own bodies for these four cases hold no values, so nothing here is made up data.
export const FIXED_BODIES: readonly FixedBody[] = [
  { name: 'fixed-source-unavailable', label: 'source-unavailable', status: 200, body: { state: 'source-unavailable' } },
  { name: 'fixed-source-changed', label: 'source-changed', status: 200, body: { state: 'source-changed' } },
  {
    name: 'fixed-could-not-confirm-unique-match',
    label: 'could-not-confirm-unique-match',
    status: 200,
    body: { state: 'could-not-confirm-unique-match' },
  },
  {
    name: 'fixed-refused-too-many-requests',
    label: 'refused, too-many-requests, no Retry-After',
    status: 429,
    body: { state: 'refused', reason: 'too-many-requests' },
  },
]

export interface LabSourceOptions {
  delayMs: number
  fixed?: FixedName
  wait?: (ms: number) => Promise<void>
}

const NO_SAVED_REPLY = 'No saved reply for this request.'

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function createLabSource(set: FixtureSet, options: LabSourceOptions): DataSource {
  const wait = options.wait ?? defaultWait
  const fixed = options.fixed === undefined ? undefined : FIXED_BODIES.find((f) => f.name === options.fixed)

  function savedBody(name: string, path: string): unknown {
    return set.fixtures.find((f) => f.name === name && f.request.path === path)?.body
  }

  return {
    async lookup(address: string, confirm?: string): Promise<LookupOutcome> {
      await wait(options.delayMs)
      if (fixed !== undefined) return parseLookupReply(fixed.status, null, fixed.body)
      const saved = set.fixtures.find(
        (f) => f.request.path === '/api/lookup' && f.request.address === address && f.request.confirm === confirm,
      )
      if (saved === undefined) return { state: 'lab-no-saved-reply' }
      return parseLookupReply(saved.status, saved.retryAfter ?? null, saved.body)
    },
    async count(): Promise<CountBody> {
      await wait(options.delayMs)
      const body = parseCountBody(savedBody('count', '/api/count'))
      if (body === null) throw new Error(NO_SAVED_REPLY)
      return body
    },
    async cities(): Promise<CitiesBody> {
      await wait(options.delayMs)
      const body = parseCitiesBody(savedBody('cities', '/api/cities'))
      if (body === null) throw new Error(NO_SAVED_REPLY)
      return body
    },
  }
}
