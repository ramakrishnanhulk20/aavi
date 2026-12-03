// Does not cover: replies the live site has not given for these buildings, or how a state is shown.
// The mutated cases change one thing in a saved reply. The property test covers the wider space.
import { describe, expect, it } from 'vitest'
import { parseLookupReply } from '../src/client/lookupReply'
import { readLive, readLiveLookups, stateOf } from './helpers/liveFixtures'

const lookups = readLiveLookups()
const answers = lookups.filter((f) => stateOf(f.body) === 'answer')

describe('parseLookupReply on the saved live replies', () => {
  it('has saved replies to read', () => {
    expect(lookups.length).toBeGreaterThanOrEqual(14)
    expect(answers.length).toBeGreaterThanOrEqual(6)
  })

  it.each(lookups.map((f) => [f.name, f] as const))('%s parses to the state its body names', (_name, f) => {
    const parsed = parseLookupReply(f.status, f.retryAfter ?? null, f.body)
    expect(parsed.state).toBe(stateOf(f.body))
    expect(parsed).toEqual(f.body)
  })

  it.each(readLive().filter((f) => f.request.path !== '/api/lookup').map((f) => [f.name, f] as const))(
    '%s is not a lookup reply and is unreadable',
    (_name, f) => {
      expect(parseLookupReply(f.status, null, f.body)).toEqual({ state: 'unreadable' })
    },
  )
})

describe('parseLookupReply on a changed answer', () => {
  const cases = answers.map((f) => [f.name, f.body as Record<string, unknown>] as const)

  it.each(cases)('%s without matchedAddress is unreadable', (_name, body) => {
    const { matchedAddress: _dropped, ...rest } = body
    expect(parseLookupReply(200, null, rest)).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s with recordCount as text is unreadable', (_name, body) => {
    expect(parseLookupReply(200, null, { ...body, recordCount: String(body.recordCount) })).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s with an http sourceUrl is unreadable', (_name, body) => {
    expect(parseLookupReply(200, null, { ...body, sourceUrl: 'http://x' })).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s with an empty sourceUrl is unreadable', (_name, body) => {
    expect(parseLookupReply(200, null, { ...body, sourceUrl: '' })).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s with a class the route never sends is unreadable', (_name, body) => {
    expect(parseLookupReply(200, null, { ...body, class: 'copper' })).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s with a key the route never sends is unreadable', (_name, body) => {
    expect(parseLookupReply(200, null, { ...body, note: 'extra' })).toEqual({ state: 'unreadable' })
  })

  it.each(cases)('%s under a status that is not 2xx is unreadable', (_name, body) => {
    expect(parseLookupReply(500, null, body)).toEqual({ state: 'unreadable' })
  })
})

describe('parseLookupReply on a refusal', () => {
  // The route's fixed refusal body. It holds no value from a request.
  const body = { state: 'refused', reason: 'too-many-requests' }

  it('gives refused with the seconds from Retry-After', () => {
    expect(parseLookupReply(429, '30', body)).toEqual({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 })
  })

  it('gives refused with null seconds when the header is missing', () => {
    expect(parseLookupReply(429, null, body)).toEqual({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: null })
  })

  it('keeps another reason as it is', () => {
    expect(parseLookupReply(400, null, { state: 'refused', reason: 'bad-body' })).toEqual({
      state: 'refused',
      reason: 'bad-body',
      retryAfterSeconds: null,
    })
  })

  it('is unreadable under a 2xx status, because the route never refuses with one', () => {
    expect(parseLookupReply(200, null, body)).toEqual({ state: 'unreadable' })
  })

  it('is unreadable when the reason is missing', () => {
    expect(parseLookupReply(429, '30', { state: 'refused' })).toEqual({ state: 'unreadable' })
  })
})

describe('parseLookupReply on things that are not a reply', () => {
  it.each([[null], [undefined], ['answer'], [7], [[]], [{}], [{ state: 'safe' }], [{ state: 7 }]])('%j is unreadable', (value) => {
    expect(parseLookupReply(200, null, value)).toEqual({ state: 'unreadable' })
  })

  it('never carries a class on unreadable or refused', () => {
    expect(Object.keys(parseLookupReply(200, null, { state: 'answer', class: 'non-lead' }))).toEqual(['state'])
    expect(Object.keys(parseLookupReply(429, null, { state: 'refused', reason: 'x', class: 'non-lead' }))).toEqual(['state'])
  })
})
