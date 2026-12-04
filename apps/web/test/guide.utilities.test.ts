// Does not cover: whether a utility's page still says what the quote says today. The quotes were checked by hand
// on 3 Dec 2026. The first half reads the saved research and checks every mapping rule against it, so it only
// runs on a machine that has that file. The second half needs nothing outside this repo.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Offer, UtilityGuide, UtilityOffer } from '../src/site/guide/types'
import { UTILITY_GUIDES } from '../src/site/guide/utilities'
import { readLiveByName } from './helpers/liveFixtures'

// The research notes live outside the repo. Point AAVI_RESEARCH_DIR at their folder to run the first half.
const RESEARCH = `${process.env.AAVI_RESEARCH_DIR ?? '.missing-research'}/utilities.json`

interface ResearchBlock {
  available?: boolean | string
  kind?: string
  quote?: string
  url?: string
}

interface ResearchEntry {
  key: string
  utility: string
  lead_page_url: string
  checked_on: string
  self_report: ResearchBlock | null
  test_kit: ResearchBlock | null
  filters: ResearchBlock | null
  replacement: ResearchBlock | null
  contact: { phone?: string } | null
}

function offerOf(available: boolean | string | undefined): Offer {
  if (available === true) return 'yes'
  if (available === 'unclear') return 'ask'
  if (available === false) return 'no'
  return 'not-found'
}

function expectedOffer(block: ResearchBlock | null, replacement: boolean): UtilityOffer {
  if (block === null || block === undefined) return { offer: 'not-found', quote: null, url: null }
  // A replacement block that states availability outright wins over the kind wording (New York's grants go to towns, not residents).
  const offer: Offer =
    replacement && block.available === undefined ? ((block.kind ?? '').startsWith('none') ? 'no' : 'yes') : offerOf(block.available)
  return { offer, quote: block.quote ?? null, url: block.url ?? null }
}

function expectedPhone(entry: ResearchEntry): string | null {
  const phone = entry.contact?.phone
  if (phone === undefined) return null
  const cut = phone.indexOf(' (')
  return cut === -1 ? phone : phone.slice(0, cut)
}

function everyString(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value)
  else if (Array.isArray(value)) for (const item of value) everyString(item, into)
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) everyString(item, into)
  return into
}

const entries: ResearchEntry[] = existsSync(RESEARCH) ? JSON.parse(readFileSync(RESEARCH, 'utf8')) : []

describe.skipIf(entries.length === 0)('the guides against the saved research', () => {
  it('has one research entry per guide', () => {
    expect(entries).toHaveLength(10)
    expect(Object.keys(UTILITY_GUIDES).sort()).toEqual(entries.map((e) => e.key).sort())
  })

  it.each(entries.map((e) => [e.key, e] as const))('maps every field of %s by the rules', (key, entry) => {
    const guide = UTILITY_GUIDES[key] as UtilityGuide
    expect(guide).toBeDefined()
    expect(guide.key).toBe(key)
    expect(guide.utility).toBe(entry.utility)
    expect(guide.leadPage).toBe(entry.lead_page_url)
    expect(guide.checkedOn).toBe(entry.checked_on)
    expect(guide.testKit).toEqual(expectedOffer(entry.test_kit, false))
    expect(guide.filters).toEqual(expectedOffer(entry.filters, false))
    expect(guide.selfReport).toEqual(expectedOffer(entry.self_report, false))
    expect(guide.replacement).toEqual(expectedOffer(entry.replacement, true))
    expect(guide.phone).toBe(expectedPhone(entry))
    expect(guide.unread).toBe(key === 'akron')
  })

  it('writes every quote word for word as the research holds it', () => {
    const strings = everyString(entries)
    for (const guide of Object.values(UTILITY_GUIDES)) {
      for (const block of [guide.testKit, guide.filters, guide.replacement, guide.selfReport]) {
        if (block.quote === null) continue
        expect(
          strings.some((text) => text.includes(block.quote as string)),
          `${guide.key}: ${block.quote}`,
        ).toBe(true)
      }
    }
  })

  it('gives the phone as printed, cut before the first bracket note', () => {
    expect(UTILITY_GUIDES.detroit?.phone).toBe('(313) 267-8000')
    expect(UTILITY_GUIDES.philadelphia?.phone).toBe('(215) 683-8825')
    expect(UTILITY_GUIDES.dallas?.phone).toBe('214-670-0915')
    expect(UTILITY_GUIDES.akron?.phone).toBeNull()
  })
})

describe('the guides on their own', () => {
  const guides = Object.values(UTILITY_GUIDES)

  it('hold the ten keys of the saved cities list', () => {
    const body = readLiveByName('cities').body as { cities: { key: string }[] }
    expect(Object.keys(UTILITY_GUIDES).sort()).toEqual(body.cities.map((c) => c.key).sort())
  })

  it('key each guide by its own key', () => {
    for (const [key, guide] of Object.entries(UTILITY_GUIDES)) expect(guide.key).toBe(key)
  })

  it('link only to https pages', () => {
    for (const guide of guides) {
      expect(guide.leadPage, guide.key).toMatch(/^https:\/\//)
      for (const block of [guide.testKit, guide.filters, guide.replacement, guide.selfReport]) {
        if (block.url !== null) expect(block.url, guide.key).toMatch(/^https:\/\//)
      }
    }
  })

  it('date every check as a plain day', () => {
    for (const guide of guides) expect(guide.checkedOn, guide.key).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('mark only Akron as unread, and give it no quote to show', () => {
    expect(guides.filter((g) => g.unread).map((g) => g.key)).toEqual(['akron'])
    const akron = UTILITY_GUIDES.akron as UtilityGuide
    for (const block of [akron.testKit, akron.filters, akron.replacement, akron.selfReport]) {
      expect(block).toEqual({ offer: 'not-found', quote: null, url: null })
    }
  })

  it('hold a Detroit quote from the Detroit water department', () => {
    expect(UTILITY_GUIDES.detroit?.testKit.quote).toBe(
      'DWSD will test for lead in the water at no charge at homes where there is a lead service line',
    )
  })

  it('hold no em-dash', () => {
    expect(JSON.stringify(UTILITY_GUIDES)).not.toContain(String.fromCharCode(0x2014))
  })
})
