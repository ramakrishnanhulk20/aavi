// Does not cover: how the strip looks, the animation frames, or what the live count route returns today.
// Every expected value is worked out here from the saved count and cities replies, never by the module.
import { describe, expect, it } from 'vitest'
import type { CitiesBody, CountBody } from '../src/client/types'
import {
  COUNT_FAILED_NOTE,
  COUNT_LOADING_LABEL,
  COUNT_UP_MS,
  CREDITS_LABEL,
  buildCountView,
  cityNameFor,
  countUpValue,
} from '../src/ui/countModel'
import { readLiveByName } from './helpers/liveFixtures'

const count = readLiveByName('count').body as CountBody

const savedCities = (readLiveByName('cities').body as { cities: { key: string; name: string; city: string | null }[] }).cities
const cities: CitiesBody = { cities: savedCities.map((c) => ({ key: c.key, name: c.name, city: c.city })) }

const asked = new Date(count.askedAt)
const HOUR = 60 * 60 * 1000
const oneHourLater = new Date(asked.getTime() + HOUR)
const twoDaysLater = new Date(asked.getTime() + 48 * HOUR)

function plainSpaces(text: string): string {
  return text.replace(/[  ]/g, ' ')
}

function timeIn(date: Date, timeZone: string): string {
  return plainSpaces(
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(date),
  )
}

function dayIn(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

function monthDayIn(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(date)
}

function expectedReadLine(now: Date, timeZone: string): string {
  const base = `READ LIVE FROM ${count.name} AT ${timeIn(asked, timeZone)}`
  return dayIn(asked, timeZone) === dayIn(now, timeZone) ? base : `${base} ON ${monthDayIn(asked, timeZone)}`
}

describe('the saved replies this file starts from', () => {
  it('has the Detroit count with an unpublished record date', () => {
    expect(count.source).toBe('detroit')
    expect(count.asOf).toBe('date not published')
    expect(cities.cities).toHaveLength(10)
  })
})

describe('cityNameFor', () => {
  it('takes the city of the entry whose key equals the count source', () => {
    expect(cityNameFor(count, cities)).toBe('Detroit')
  })

  it('falls back to the utility name when no entry has the count source as its key', () => {
    const other: CitiesBody = { cities: cities.cities.filter((c) => c.key !== count.source) }
    expect(cityNameFor(count, other)).toBe(count.name)
  })

  it('falls back to the utility name when the matching entry has no city', () => {
    const noCity: CitiesBody = { cities: cities.cities.map((c) => (c.key === count.source ? { ...c, city: null } : c)) }
    expect(cityNameFor(count, noCity)).toBe(count.name)
  })

  it('falls back to the utility name when the matching entry has an empty city', () => {
    const empty: CitiesBody = { cities: cities.cities.map((c) => (c.key === count.source ? { ...c, city: '' } : c)) }
    expect(cityNameFor(count, empty)).toBe(count.name)
  })

  it('falls back to the utility name when there is no cities reply', () => {
    expect(cityNameFor(count, null)).toBe(count.name)
  })

  it('does not take the city of another entry', () => {
    const swapped: CitiesBody = { cities: cities.cities.map((c) => ({ ...c, city: c.key === 'denver' ? 'Denver' : null })) }
    expect(cityNameFor(count, swapped)).toBe(count.name)
  })
})

describe('buildCountView percent and sentence', () => {
  it('rounds the unknown share of the whole', () => {
    const expected = Math.round((count.counts.unknown / count.total) * 100)
    expect(expected).toBe(80)
    expect(buildCountView(count, cities, oneHourLater, 'UTC').percent).toBe(expected)
  })

  it('rounds half up and rounds down below half', () => {
    const half = { ...count, total: 200, counts: { ...count.counts, unknown: 101 } }
    const below = { ...count, total: 1000, counts: { ...count.counts, unknown: 404 } }
    expect(buildCountView(half, cities, oneHourLater, 'UTC').percent).toBe(Math.round(50.5))
    expect(buildCountView(below, cities, oneHourLater, 'UTC').percent).toBe(40)
  })

  it('writes the sentence with the city and en-US grouped numbers', () => {
    const grouped = new Intl.NumberFormat('en-US')
    const expected = `of Detroit's ${grouped.format(count.total)} service lines are unknown in the utility's own record, and ${grouped.format(count.counts.lead)} are lead.`
    expect(expected).toBe(
      "of Detroit's 253,960 service lines are unknown in the utility's own record, and 16,937 are lead.",
    )
    expect(buildCountView(count, cities, oneHourLater, 'UTC').sentence).toBe(expected)
  })

  it('names the utility in the sentence when no city is known', () => {
    const view = buildCountView(count, null, oneHourLater, 'UTC')
    expect(view.sentence.startsWith(`of ${count.name}'s 253,960 service lines`)).toBe(true)
  })
})

describe('buildCountView readLine', () => {
  it('reads "7:02 PM" in UTC with no date when now is an hour after the read', () => {
    const view = buildCountView(count, cities, oneHourLater, 'UTC')
    expect(view.readLine).toBe(`READ LIVE FROM ${count.name} AT 7:02 PM`)
    expect(view.readLine).toBe(expectedReadLine(oneHourLater, 'UTC'))
  })

  it('reads the Detroit clock time with no date when now is an hour after the read', () => {
    const view = buildCountView(count, cities, oneHourLater, 'America/Detroit')
    expect(view.readLine).toBe(`READ LIVE FROM ${count.name} AT 2:02 PM`)
    expect(view.readLine).toBe(expectedReadLine(oneHourLater, 'America/Detroit'))
  })

  it('adds the month and day when now is two days after the read', () => {
    const utc = buildCountView(count, cities, twoDaysLater, 'UTC')
    const detroit = buildCountView(count, cities, twoDaysLater, 'America/Detroit')
    expect(utc.readLine).toBe(`READ LIVE FROM ${count.name} AT 7:02 PM ON Dec 3`)
    expect(detroit.readLine).toBe(`READ LIVE FROM ${count.name} AT 2:02 PM ON Dec 3`)
    expect(utc.readLine).toBe(expectedReadLine(twoDaysLater, 'UTC'))
    expect(detroit.readLine).toBe(expectedReadLine(twoDaysLater, 'America/Detroit'))
  })

  it('compares the calendar days in the given time zone, not in UTC', () => {
    const justAfterUtcMidnight = new Date('2026-12-04T02:00:00.000Z')
    expect(dayIn(justAfterUtcMidnight, 'UTC')).not.toBe(dayIn(asked, 'UTC'))
    expect(dayIn(justAfterUtcMidnight, 'America/Detroit')).toBe(dayIn(asked, 'America/Detroit'))
    expect(buildCountView(count, cities, justAfterUtcMidnight, 'UTC').readLine).toBe(
      `READ LIVE FROM ${count.name} AT 7:02 PM ON Dec 3`,
    )
    expect(buildCountView(count, cities, justAfterUtcMidnight, 'America/Detroit').readLine).toBe(
      `READ LIVE FROM ${count.name} AT 2:02 PM`,
    )
  })

  it('never prints a narrow or no-break space', () => {
    for (const now of [oneHourLater, twoDaysLater]) {
      expect(buildCountView(count, cities, now, 'UTC').readLine).not.toMatch(/[  ]/)
    }
  })
})

describe('buildCountView recordDateLine', () => {
  it('says the utility publishes no date', () => {
    expect(count.asOf).toBe('date not published')
    expect(buildCountView(count, cities, oneHourLater, 'UTC').recordDateLine).toBe(
      'THE UTILITY PUBLISHES NO DATE FOR ITS RECORD',
    )
  })

  it('says the date could not be read', () => {
    const unavailable: CountBody = { ...count, asOf: 'date unavailable' }
    expect(buildCountView(unavailable, cities, oneHourLater, 'UTC').recordDateLine).toBe(
      "THE RECORD'S DATE COULD NOT BE READ",
    )
  })

  it('prints the basis and the day when a date is given', () => {
    const edited: CountBody = { ...count, asOf: { date: '2024-10-16', basis: 'layer last edited' } }
    const updated: CountBody = { ...count, asOf: { date: '2025-01-05', basis: 'dataset last updated' } }
    expect(buildCountView(edited, cities, oneHourLater, 'UTC').recordDateLine).toBe(
      'RECORD LAYER LAST EDITED OCT 16, 2024',
    )
    expect(buildCountView(updated, cities, oneHourLater, 'UTC').recordDateLine).toBe(
      'RECORD DATASET LAST UPDATED JAN 5, 2025',
    )
  })

  it('does not say RECORD twice when the basis is the record date', () => {
    const dated: CountBody = { ...count, asOf: { date: '2024-10-16', basis: 'record date' } }
    expect(buildCountView(dated, cities, oneHourLater, 'UTC').recordDateLine).toBe('RECORD DATE OCT 16, 2024')
  })

  it('does not move the printed day with the time zone', () => {
    const edited: CountBody = { ...count, asOf: { date: '2024-10-16', basis: 'layer last edited' } }
    const lines = ['UTC', 'America/Detroit', 'Pacific/Auckland'].map(
      (zone) => buildCountView(edited, cities, oneHourLater, zone).recordDateLine,
    )
    expect(new Set(lines)).toEqual(new Set(['RECORD LAYER LAST EDITED OCT 16, 2024']))
  })
})

describe('buildCountView wording', () => {
  it('holds none of the words the site never uses', () => {
    const banned = /\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i
    for (const asOf of [count.asOf, 'date unavailable' as const, { date: '2024-10-16', basis: 'record date' as const }]) {
      const view = buildCountView({ ...count, asOf }, cities, twoDaysLater, 'UTC')
      for (const text of [view.sentence, view.readLine, view.recordDateLine]) expect(text).not.toMatch(banned)
    }
  })
})

describe('countUpValue', () => {
  it('starts at zero', () => {
    expect(countUpValue(80, 0)).toBe(0)
  })

  it('is seven eighths of the way at the halfway time', () => {
    expect(countUpValue(80, 600)).toBe(Math.round(80 * 0.875))
    expect(countUpValue(100, 600)).toBe(Math.round(100 * 0.875))
  })

  it('reaches the target at the end time and stays there', () => {
    expect(countUpValue(80, 1200)).toBe(80)
    expect(countUpValue(80, 5000)).toBe(80)
  })

  it('holds at zero for a negative time', () => {
    expect(countUpValue(80, -300)).toBe(0)
  })

  it('never goes down as time passes', () => {
    let last = 0
    for (let ms = 0; ms <= 1300; ms += 50) {
      const value = countUpValue(80, ms)
      expect(value).toBeGreaterThanOrEqual(last)
      last = value
    }
  })
})

describe('the constants', () => {
  it('holds the loading label, the failure note, the credits label and the run time', () => {
    expect(COUNT_LOADING_LABEL).toBe('READING THE LATEST COUNT')
    expect(COUNT_FAILED_NOTE).toBe('The live count is not available right now.')
    expect(CREDITS_LABEL).toBe('RECORDS FROM')
    expect(COUNT_UP_MS).toBe(1200)
  })
})
