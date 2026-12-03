// Does not cover: a real network, the Lab pages that choose a source, or a saved reply with a Retry-After.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FIXED_BODIES, createLabSource, type FixedName } from '../src/ui/labSource'
import { loadFixtures, type FixtureSet } from '../src/ui/loadFixtures'
import { LIVE_DIR, readLiveByName, readLiveLookups } from './helpers/liveFixtures'

const set = loadFixtures(LIVE_DIR)

function addressOf(name: string): string {
  const address = readLiveByName(name).request.address
  if (address === undefined) throw new Error(`saved reply ${name} has no address`)
  return address
}

function confirmOf(name: string): string {
  const confirm = readLiveByName(name).request.confirm
  if (confirm === undefined) throw new Error(`saved reply ${name} has no confirm`)
  return confirm
}

function stubbedWait() {
  const waited: number[] = []
  const wait = async (ms: number): Promise<void> => {
    waited.push(ms)
  }
  return { waited, wait }
}

function sourceWith(options: { fixed?: FixedName; delayMs?: number } = {}, from: FixtureSet = set) {
  const { waited, wait } = stubbedWait()
  const source = createLabSource(from, { delayMs: options.delayMs ?? 400, wait, ...(options.fixed ? { fixed: options.fixed } : {}) })
  return { source, waited }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('FIXED_BODIES', () => {
  it('holds the four route bodies in order, with their labels', () => {
    expect(FIXED_BODIES).toEqual([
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
    ])
  })
})

describe('lookup from the saved replies', () => {
  it('returns every saved reply for the address and confirm it was saved with', async () => {
    const { source } = sourceWith()
    const saved = readLiveLookups()
    expect(saved.length).toBeGreaterThanOrEqual(10)
    for (const f of saved) {
      const reply = await source.lookup(f.request.address as string, f.request.confirm)
      expect(reply, f.name).toEqual(f.body)
    }
  })

  it('returns a saved answer with the class written in the file', async () => {
    const { source } = sourceWith()
    const reply = await source.lookup(addressOf('lead-detroit-store'))
    expect(reply).toMatchObject({ state: 'answer', class: 'lead' })
  })

  it('returns the first reply with no confirm and the confirmed reply with the saved confirm', async () => {
    const { source } = sourceWith()
    const address = addressOf('stlouis-cityhall')
    expect(address).toBe(addressOf('stlouis-cityhall-confirmed'))
    const first = await source.lookup(address)
    const firstSaved = readLiveByName('stlouis-cityhall').body as { choices: string[] }
    expect(first).toEqual({ state: 'confirm-address', choices: firstSaved.choices })
    const confirmed = await source.lookup(address, confirmOf('stlouis-cityhall-confirmed'))
    expect(confirmed).toEqual(readLiveByName('stlouis-cityhall-confirmed').body)
    expect(confirmed).toMatchObject({ state: 'answer', class: 'lead' })
  })

  it('says there is no saved reply, with no class, for a request nothing was saved for', async () => {
    const { source } = sourceWith()
    const saved = addressOf('lead-detroit-store')
    const misses = [
      await source.lookup(saved.split('').reverse().join('')),
      await source.lookup(saved, 'a choice that was never saved'),
      await source.lookup(saved.toUpperCase()),
      await source.lookup(''),
    ]
    for (const reply of misses) {
      expect(reply).toEqual({ state: 'lab-no-saved-reply' })
      expect(Object.keys(reply)).toEqual(['state'])
      expect(JSON.stringify(reply)).not.toContain('"class"')
    }
  })

  it('says there is no saved reply for an empty set', async () => {
    const { source } = sourceWith({}, { fixtures: [], newestSavedAt: null })
    expect(await source.lookup(addressOf('lead-detroit-store'))).toEqual({ state: 'lab-no-saved-reply' })
  })

  it('ignores a saved reply whose path is not the lookup route', async () => {
    const lead = set.fixtures.find((f) => f.name === 'lead-detroit-store')
    if (lead === undefined) throw new Error('lead-detroit-store is not saved')
    const moved = { ...lead, request: { ...lead.request, path: '/api/count' } }
    const { source } = sourceWith({}, { fixtures: [moved], newestSavedAt: moved.savedAt })
    expect(await source.lookup(addressOf('lead-detroit-store'))).toEqual({ state: 'lab-no-saved-reply' })
  })
})

describe('count and cities from the saved replies', () => {
  it('returns the saved count after parsing', async () => {
    const { source } = sourceWith()
    const count = await source.count()
    expect(count).toEqual(readLiveByName('count').body)
    expect(count.total).toBe(253960)
    expect(count.counts.lead).toBe(16937)
  })

  it('returns the saved cities after parsing', async () => {
    const { source } = sourceWith()
    const saved = readLiveByName('cities').body as { cities: { key: string; name: string; city?: string | null }[] }
    const cities = await source.cities()
    expect(cities.cities.length).toBe(saved.cities.length)
    expect(cities.cities.length).toBeGreaterThan(0)
    expect(cities.cities.map((c) => ({ key: c.key, name: c.name }))).toEqual(
      saved.cities.map((c) => ({ key: c.key, name: c.name })),
    )
    expect(cities.cities.find((c) => c.key === 'detroit')).toEqual({
      key: 'detroit',
      name: 'Detroit Water and Sewerage Department',
      city: 'Detroit',
    })
  })

  it('rejects when the saved reply is missing, on the wrong path, or not a count', async () => {
    const none: FixtureSet = { fixtures: [], newestSavedAt: null }
    const { source: empty } = sourceWith({}, none)
    await expect(empty.count()).rejects.toThrow(new Error('No saved reply for this request.'))
    await expect(empty.cities()).rejects.toThrow(new Error('No saved reply for this request.'))

    const count = set.fixtures.find((f) => f.name === 'count')
    const cities = set.fixtures.find((f) => f.name === 'cities')
    if (count === undefined || cities === undefined) throw new Error('count and cities are not saved')
    const wrongPath: FixtureSet = {
      fixtures: [
        { ...count, request: { ...count.request, path: '/api/cities' } },
        { ...cities, request: { ...cities.request, path: '/api/count' } },
      ],
      newestSavedAt: null,
    }
    const { source: moved } = sourceWith({}, wrongPath)
    await expect(moved.count()).rejects.toThrow('No saved reply for this request.')
    await expect(moved.cities()).rejects.toThrow('No saved reply for this request.')

    const notCounts: FixtureSet = {
      fixtures: [
        { ...count, body: { state: 'source-unavailable' } },
        { ...cities, body: { state: 'source-unavailable' } },
      ],
      newestSavedAt: null,
    }
    const { source: unreadable } = sourceWith({}, notCounts)
    await expect(unreadable.count()).rejects.toThrow('No saved reply for this request.')
    await expect(unreadable.cities()).rejects.toThrow('No saved reply for this request.')
  })
})

describe('fixed bodies', () => {
  const expected: [FixedName, unknown][] = [
    ['fixed-source-unavailable', { state: 'source-unavailable' }],
    ['fixed-source-changed', { state: 'source-changed' }],
    ['fixed-could-not-confirm-unique-match', { state: 'could-not-confirm-unique-match' }],
    ['fixed-refused-too-many-requests', { state: 'refused', reason: 'too-many-requests', retryAfterSeconds: null }],
  ]

  it.each(expected)('%s answers every request with its own state', async (fixed, reply) => {
    const { source } = sourceWith({ fixed })
    expect(await source.lookup(addressOf('lead-detroit-store'))).toEqual(reply)
    expect(await source.lookup(addressOf('stlouis-cityhall'), confirmOf('stlouis-cityhall-confirmed'))).toEqual(reply)
    expect(await source.lookup('')).toEqual(reply)
  })
})

describe('the wait before each reply', () => {
  it('waits for delayMs before every method', async () => {
    const { source, waited } = sourceWith({ delayMs: 3000 })
    await source.lookup(addressOf('lead-detroit-store'))
    await source.lookup(addressOf('lead-detroit-store'), 'a choice that was never saved')
    await source.count()
    await source.cities()
    await createLabSource(set, { delayMs: 3000, fixed: 'fixed-source-changed', wait: async (ms) => void waited.push(ms) }).lookup('')
    const { source: empty, waited: emptyWaited } = sourceWith({ delayMs: 12000 }, { fixtures: [], newestSavedAt: null })
    await expect(empty.count()).rejects.toThrow()
    await expect(empty.cities()).rejects.toThrow()
    expect(waited).toEqual([3000, 3000, 3000, 3000, 3000])
    expect(emptyWaited).toEqual([12000, 12000])
  })

  it('holds the reply back until the default wait has run the whole delay', async () => {
    vi.useFakeTimers()
    const source = createLabSource(set, { delayMs: 3000 })
    let settled = false
    const pending = source.lookup(addressOf('lead-detroit-store')).then((reply) => {
      settled = true
      return reply
    })
    await vi.advanceTimersByTimeAsync(2999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe(true)
    expect(await pending).toEqual(readLiveByName('lead-detroit-store').body)
  })
})
