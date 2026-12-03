// Does not cover: the frame pages, the browser clock, or how the rail looks. It checks the plain numbers and lists only.
import { describe, expect, it } from 'vitest'
import {
  CONFIRM_CLICK_MS,
  DELAYS_MS,
  TYPE_START_MS,
  TYPE_STEP_MS,
  frameNames,
  isConfirmedName,
  isFixedName,
  parseFrameQuery,
  plannedAddress,
  railGroups,
  submitAtMs,
  typingSchedule,
} from '../src/ui/labFrameScript'
import { loadFixtures } from '../src/ui/loadFixtures'
import { LIVE_DIR, readLiveByName, readLiveLookups, stateOf } from './helpers/liveFixtures'

const set = loadFixtures(LIVE_DIR)
const FIXED = [
  'fixed-source-unavailable',
  'fixed-source-changed',
  'fixed-could-not-confirm-unique-match',
  'fixed-refused-too-many-requests',
]

describe('timing numbers', () => {
  it('holds the agreed constants', () => {
    expect(TYPE_START_MS).toBe(600)
    expect(TYPE_STEP_MS).toBe(40)
    expect(CONFIRM_CLICK_MS).toBe(1200)
    expect([...DELAYS_MS]).toEqual([400, 3000, 12000])
  })

  it('types one character at a time, 40 ms apart, from 600 ms', () => {
    expect(typingSchedule('ab')).toEqual([
      { atMs: 600, value: 'a' },
      { atMs: 640, value: 'ab' },
    ])
    expect(typingSchedule('')).toEqual([])
  })

  it('has one step per character of a saved address, ending on the whole text', () => {
    const address = readLiveByName('lead-detroit-store').request.address as string
    const schedule = typingSchedule(address)
    expect(schedule).toHaveLength(address.length)
    expect(schedule[0]).toEqual({ atMs: 600, value: address.slice(0, 1) })
    expect(schedule[schedule.length - 1]).toEqual({ atMs: 600 + 40 * (address.length - 1), value: address })
    expect(submitAtMs(address)).toBe(600 + 40 * address.length)
  })

  it('submits right after the last character', () => {
    expect(submitAtMs('ab')).toBe(680)
    expect(submitAtMs('')).toBe(600)
  })
})

describe('names', () => {
  it('knows a confirmed name by its ending', () => {
    expect(isConfirmedName('stlouis-cityhall-confirmed')).toBe(true)
    expect(isConfirmedName('stlouis-cityhall')).toBe(false)
    expect(isConfirmedName('confirmed')).toBe(false)
    expect(isConfirmedName('stlouis-cityhall-confirmed-late')).toBe(false)
  })

  it('knows the four fixed names and nothing else', () => {
    for (const name of FIXED) expect(isFixedName(name)).toBe(true)
    for (const name of ['count', 'cities', 'fixed', 'fixed-source', 'lead-detroit-store', '']) {
      expect(isFixedName(name)).toBe(false)
    }
  })
})

describe('parseFrameQuery', () => {
  const names = ['lead-detroit-store', 'a/b', 'a\\b', 'a..b', '..', 'fixed-source-changed']

  it('defaults to 400 ms and full motion', () => {
    expect(parseFrameQuery({ f: 'lead-detroit-store' }, names)).toEqual({
      file: 'lead-detroit-store',
      delayMs: 400,
      motion: 'full',
    })
    expect(parseFrameQuery({ f: 'fixed-source-changed', d: undefined, m: undefined }, names)).toEqual({
      file: 'fixed-source-changed',
      delayMs: 400,
      motion: 'full',
    })
  })

  it('reads each allowed delay and both motion values', () => {
    for (const d of DELAYS_MS) {
      expect(parseFrameQuery({ f: 'lead-detroit-store', d: String(d) }, names)?.delayMs).toBe(d)
    }
    expect(parseFrameQuery({ f: 'lead-detroit-store', m: 'reduced' }, names)?.motion).toBe('reduced')
    expect(parseFrameQuery({ f: 'lead-detroit-store', m: 'full' }, names)?.motion).toBe('full')
    expect(parseFrameQuery({ f: 'lead-detroit-store', d: '12000', m: 'reduced' }, names)).toEqual({
      file: 'lead-detroit-store',
      delayMs: 12000,
      motion: 'reduced',
    })
  })

  it('refuses a missing, unknown or path-like name, even when the name is in the list', () => {
    expect(parseFrameQuery({}, names)).toBeNull()
    expect(parseFrameQuery({ f: '' }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'not-saved' }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'a/b' }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'a\\b' }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'a..b' }, names)).toBeNull()
    expect(parseFrameQuery({ f: '..' }, names)).toBeNull()
  })

  it('refuses a delay that is not one of the three', () => {
    for (const d of ['', '0', '399', '1000', '0400', '400.0', ' 400', '+400', '-400', 'abc', '3e3']) {
      expect(parseFrameQuery({ f: 'lead-detroit-store', d }, names), d).toBeNull()
    }
  })

  it('refuses a motion value that is not exactly full or reduced', () => {
    for (const m of ['', 'FULL', 'Reduced', 'slow', 'none', ' full']) {
      expect(parseFrameQuery({ f: 'lead-detroit-store', m }, names), m).toBeNull()
    }
  })

  it('refuses any value given more than once', () => {
    expect(parseFrameQuery({ f: ['lead-detroit-store'] }, names)).toBeNull()
    expect(parseFrameQuery({ f: ['lead-detroit-store', 'lead-detroit-store'] }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'lead-detroit-store', d: ['400'] }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'lead-detroit-store', d: ['400', '3000'] }, names)).toBeNull()
    expect(parseFrameQuery({ f: 'lead-detroit-store', m: ['full'] }, names)).toBeNull()
  })
})

describe('frameNames', () => {
  it('lists every saved lookup, then the four fixed names, and not count or cities', () => {
    const names = frameNames(set)
    const lookups = readLiveLookups().map((f) => f.name)
    expect(lookups).toHaveLength(17)
    expect(names).toEqual([...lookups, ...FIXED])
    expect(names).not.toContain('count')
    expect(names).not.toContain('cities')
  })

  it('lists only the four fixed names for an empty set', () => {
    expect(frameNames({ fixtures: [], newestSavedAt: null })).toEqual(FIXED)
  })
})

describe('plannedAddress', () => {
  it('gives the saved address for a lookup name, the fallback for a fixed name, and null for any other', () => {
    const saved = readLiveByName('lead-detroit-store').request.address
    expect(saved).toBeTypeOf('string')
    expect(plannedAddress(set, 'lead-detroit-store', 'the fallback')).toBe(saved)
    const confirmed = readLiveByName('stlouis-cityhall-confirmed').request.address
    expect(plannedAddress(set, 'stlouis-cityhall-confirmed', 'the fallback')).toBe(confirmed)
    for (const name of FIXED) expect(plannedAddress(set, name, 'the fallback')).toBe('the fallback')
    expect(plannedAddress(set, 'not-saved', 'the fallback')).toBeNull()
    expect(plannedAddress(set, 'count', 'the fallback')).toBeNull()
    expect(plannedAddress(set, 'cities', 'the fallback')).toBeNull()
  })
})

describe('railGroups', () => {
  const groups = railGroups(set)
  const lookups = readLiveLookups()

  it('puts each saved answer in answers with the class written in its file, in file name order', () => {
    const answers = lookups
      .filter((f) => stateOf(f.body) === 'answer')
      .map((f) => ({ name: f.name, cls: (f.body as { class: string }).class }))
    expect(answers).toHaveLength(11)
    expect(groups.answers).toEqual(answers)
    expect(groups.answers.find((a) => a.name === 'lead-detroit-store')?.cls).toBe('lead')
    expect(groups.answers.find((a) => a.name === 'galvanized-detroit-alumni-house')?.cls).toBe(
      'galvanized-requiring-replacement',
    )
    expect(groups.answers.find((a) => a.name === 'stlouis-cityhall-confirmed')?.cls).toBe('lead')
    expect(groups.answers.find((a) => a.name === 'nonlead-dc-wilson')?.cls).toBe('non-lead')
    expect(groups.answers.find((a) => a.name === 'split-akron-cityhall')?.cls).toBe('unknown')
  })

  it('puts every other saved lookup in others with its state', () => {
    expect(groups.others).toEqual([
      { name: 'more-than-one-philadelphia-carpenter', state: 'more-than-one-address' },
      { name: 'nomatch-denver-cityhall', state: 'no-exact-match' },
      { name: 'notfound-detroit', state: 'address-not-found' },
      { name: 'sf-cityhall-confirmed', state: 'not-covered' },
      { name: 'sf-cityhall', state: 'confirm-address' },
      { name: 'stlouis-cityhall', state: 'confirm-address' },
    ])
    expect(groups.answers.length + groups.others.length).toBe(lookups.length)
  })

  it('lists the four fixed bodies with their labels, and the one state with no saved reply', () => {
    expect(groups.fixed).toEqual([
      { name: 'fixed-source-unavailable', label: 'source-unavailable' },
      { name: 'fixed-source-changed', label: 'source-changed' },
      { name: 'fixed-could-not-confirm-unique-match', label: 'could-not-confirm-unique-match' },
      { name: 'fixed-refused-too-many-requests', label: 'refused, too-many-requests, no Retry-After' },
    ])
    expect(groups.missing).toEqual(['could-not-confirm-utility'])
  })

  it('leaves count and cities out of every group', () => {
    const listed = [...groups.answers.map((a) => a.name), ...groups.others.map((o) => o.name)]
    expect(listed).not.toContain('count')
    expect(listed).not.toContain('cities')
  })

  it('never gives an answer a class the file does not hold', () => {
    const lead = set.fixtures.find((f) => f.name === 'lead-detroit-store')
    if (lead === undefined) throw new Error('lead-detroit-store is not saved')
    const badClass = { ...lead, name: 'bad-class', body: { ...(lead.body as object), class: 'safe' } }
    const noState = { ...lead, name: 'no-state', body: { note: 'no state here' } }
    const odd = railGroups({ fixtures: [badClass, noState], newestSavedAt: null })
    expect(odd.answers).toEqual([])
    expect(odd.others).toEqual([
      { name: 'bad-class', state: 'answer' },
      { name: 'no-state', state: 'unreadable' },
    ])
  })

  it('has empty answers and others for an empty set', () => {
    const empty = railGroups({ fixtures: [], newestSavedAt: null })
    expect(empty.answers).toEqual([])
    expect(empty.others).toEqual([])
    expect(empty.fixed).toHaveLength(4)
    expect(empty.missing).toEqual(['could-not-confirm-utility'])
  })
})
