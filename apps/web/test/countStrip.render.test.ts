// Does not cover: the count-up frames in a browser, the stylesheet, or fetching the replies. It renders to
// static markup, so effects do not run, and it checks the words and the order they come in.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CitiesBody, CountBody } from '../src/client/types'
import type { Load } from '../src/ui/countModel'
import { Credits } from '../src/ui/Credits'
import { LiveCount } from '../src/ui/LiveCount'
import { readLiveByName } from './helpers/liveFixtures'

const count = readLiveByName('count').body as CountBody

const savedCities = (readLiveByName('cities').body as { cities: { key: string; name: string; city: string | null }[] }).cities
const cities: CitiesBody = { cities: savedCities.map((c) => ({ key: c.key, name: c.name, city: c.city })) }

const percent = Math.round((count.counts.unknown / count.total) * 100)
const grouped = new Intl.NumberFormat('en-US')

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function sentenceFor(place: string): string {
  return `of ${place}'s ${grouped.format(count.total)} service lines are unknown in the utility's own record, and ${grouped.format(count.counts.lead)} are lead.`
}

const loading: Load<never> = { status: 'loading' }
const failed: Load<never> = { status: 'failed' }
const countOk: Load<CountBody> = { status: 'ok', value: count }
const citiesOk: Load<CitiesBody> = { status: 'ok', value: cities }

function strip(countState: Load<CountBody>, citiesState: Load<CitiesBody>, reducedMotion: boolean): string {
  return renderToStaticMarkup(createElement(LiveCount, { count: countState, cities: citiesState, reducedMotion }))
}

function credits(citiesState: Load<CitiesBody>): string {
  return renderToStaticMarkup(createElement(Credits, { cities: citiesState }))
}

function clockText(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
    .format(date)
    .replace(/[  ]/g, ' ')
}

function dayText(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the live count while it waits', () => {
  it('shows the loading label and no percent while the count loads', () => {
    const html = strip(loading, loading, true)
    expect(html).toContain('READING THE LATEST COUNT')
    expect(html).not.toContain('%')
  })

  it('shows the loading label and no percent while the count loads and the cities failed', () => {
    const html = strip(loading, failed, true)
    expect(html).toContain('READING THE LATEST COUNT')
    expect(html).not.toContain('%')
  })

  it('stays on the loading markup when the count is in and the cities are still loading', () => {
    const html = strip(countOk, loading, true)
    expect(html).toBe(strip(loading, loading, true))
    expect(html).toContain('READING THE LATEST COUNT')
    expect(html).not.toContain('%')
    expect(html).not.toContain('service lines')
  })
})

describe('the live count when it failed', () => {
  it('shows the failure note and no percent', () => {
    for (const citiesState of [loading, failed, citiesOk]) {
      const html = strip(failed, citiesState, true)
      expect(html).toContain('The live count is not available right now.')
      expect(html).not.toContain('%')
      expect(html).not.toContain('READING THE LATEST COUNT')
    }
  })
})

describe('the live count when it loaded', () => {
  it('shows the percent, the sentence and both label lines when motion is reduced', () => {
    const asked = new Date(count.askedAt)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(asked.getTime() + 60 * 60 * 1000))
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const sameDay = dayText(asked, zone) === dayText(new Date(), zone)
    const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: zone }).format(asked)
    const readLine = `READ LIVE FROM ${count.name} AT ${clockText(asked, zone)}${sameDay ? '' : ` ON ${monthDay}`}`

    const html = strip(countOk, citiesOk, true)
    expect(html).toContain(`>${percent}%<`)
    expect(html).not.toContain('>0%<')
    expect(html).toContain(escaped(sentenceFor('Detroit')))
    expect(html).toContain(escaped(readLine))
    expect(html).toContain('THE UTILITY PUBLISHES NO DATE FOR ITS RECORD')
    expect(html).not.toContain('READING THE LATEST COUNT')
  })

  it('prints the percent once for the eye and once for a screen reader', () => {
    const html = strip(countOk, citiesOk, true)
    expect(html).toContain(`<span aria-hidden="true">${percent}%</span>`)
    expect(html).toContain(`<span class="sr-only">${percent}%</span>`)
  })

  it('starts the visible number at zero when motion is not reduced, and still gives a screen reader the real one', () => {
    const html = strip(countOk, citiesOk, false)
    expect(html).toContain('<span aria-hidden="true">0%</span>')
    expect(html).toContain(`<span class="sr-only">${percent}%</span>`)
  })

  it('names the utility in the sentence when the cities failed', () => {
    const html = strip(countOk, failed, true)
    expect(html).toContain(escaped(sentenceFor(count.name)))
    expect(html).toContain(`>${percent}%<`)
    expect(html).not.toContain('READING THE LATEST COUNT')
  })

  it('holds none of the words the site never uses', () => {
    const html = strip(countOk, citiesOk, true)
    expect(html).not.toMatch(/\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i)
  })
})

describe('the credits', () => {
  it('shows the label and all ten utility names in the order the cities reply gave them', () => {
    const html = credits(citiesOk)
    expect(html).toContain('RECORDS FROM')
    expect(cities.cities).toHaveLength(10)
    let from = html.indexOf('RECORDS FROM')
    for (const city of cities.cities) {
      const at = html.indexOf(`<span>${escaped(city.name)}</span>`, from)
      expect(at, city.name).toBeGreaterThan(from)
      from = at
    }
  })

  it('puts a mark between names and none before the first', () => {
    const html = credits(citiesOk)
    expect(html.match(/<svg/g)).toHaveLength(9)
    expect(html).toContain(`<li><span>${escaped(cities.cities[0]?.name ?? '')}</span></li>`)
  })

  it('renders nothing while the cities load, after they failed, or when there are none', () => {
    expect(credits(loading)).toBe('')
    expect(credits(failed)).toBe('')
    expect(credits({ status: 'ok', value: { cities: [] } })).toBe('')
  })
})
