// Does not cover: the record chip's animation frames, or what the live count route returns today.
// Every expected value is worked out here from the saved count and cities replies, never by the module.
import { describe, expect, it } from 'vitest'
import type { CitiesBody, CountBody } from '../src/client/types'
import { COUNT_UP_MS, cityNameFor, countUpValue } from '../src/ui/countModel'
import { readLiveByName } from './helpers/liveFixtures'

const count = readLiveByName('count').body as CountBody

const savedCities = (readLiveByName('cities').body as { cities: { key: string; name: string; city: string | null }[] }).cities
const cities: CitiesBody = { cities: savedCities.map((c) => ({ key: c.key, name: c.name, city: c.city })) }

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
  it('holds the run time of the count-up', () => {
    expect(COUNT_UP_MS).toBe(1200)
  })
})
