// Does not cover: the fetch of /api/cities, the rail filling on first view, the Reveal entrances, how a browser lays
// the page out at 375px or 960px, or the page frame's own header and footer. It renders to static markup, so it
// checks the words, the order, the links and the attributes of the first paint, and the sum behind the live row.
// Every expected line of copy is typed here from the design spec.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ADD_CITY_URL, GITHUB_URL } from '../src/site/nav'
import { UtilitiesPage, UtilitiesView, readUnknownShare } from '../src/site/utilities/UtilitiesPage'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const LONG_DASH = String.fromCharCode(0x2014)

const loadingHtml = renderToStaticMarkup(createElement(UtilitiesView, { live: { status: 'loading' } }))
const failedHtml = renderToStaticMarkup(createElement(UtilitiesView, { live: { status: 'failed' } }))
const okHtml = renderToStaticMarkup(
  createElement(UtilitiesView, { live: { status: 'ok', value: { pct: 78.37, total: 1234567, cities: 10 } } }),
)

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function unescaped(text: string): string {
  return text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
}

function textOf(markup: string): string {
  return unescaped(markup.replace(/<[^>]*>/g, ''))
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : unescaped(found[1] ?? '')
}

function hasAttr(tag: string, name: string): boolean {
  return new RegExp(`\\s${name}(=|\\s|>|/)`, 'i').test(tag)
}

function headings(markup: string, level: 'h1' | 'h2' | 'h3'): string[] {
  return [...markup.matchAll(new RegExp(`<${level}[^>]*>([\\s\\S]*?)</${level}>`, 'g'))].map((m) => textOf(m[1] ?? ''))
}

interface Anchor {
  open: string
  href: string
  text: string
}

function anchors(markup: string): Anchor[] {
  return [...markup.matchAll(/(<a\s[^>]*>)([\s\S]*?)<\/a>/g)].map((m) => ({
    open: m[1] ?? '',
    href: attr(m[1] ?? '', 'href') ?? '',
    text: textOf(m[2] ?? ''),
  }))
}

function anchorTo(markup: string, text: string): Anchor {
  const found = anchors(markup).find((a) => a.text.startsWith(text))
  if (found === undefined) throw new Error(`no link that starts with "${text}"`)
  return found
}

const ARROW_TEXT = ' ↗ (opens in a new tab)'

const ISSUE_URL = `${GITHUB_URL}/issues/new?title=Add%20my%20city&body=Utility%20name%3A%0AInventory%20link%3A`

const EXTERNAL: readonly { text: string; href: string }[] = [
  { text: '40 CFR 141.84', href: 'https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-141/subpart-I/section-141.84' },
  {
    text: 'Environmental Policy Innovation Center, from EPA data',
    href: 'https://www.policyinnovation.org/insights/what-best-available-data-tells-us-about-lead-service-lines',
  },
  { text: 'Philadelphia Water Department', href: 'https://water.phila.gov/blog/another-year-of-pwd-customer-survey-results/' },
  { text: 'Iowa Association of Realtors', href: 'https://iowarealtors.com/blog/main/lead-service-line-disclosure-begins-january-1/' },
  {
    text: 'Greater Cincinnati Water Works',
    href: 'https://www.cincinnati-oh.gov/water/assistance-programs/important-landlord-tenant-information/',
  },
  { text: 'Ask for your city', href: ISSUE_URL },
  { text: 'Add it yourself', href: ADD_CITY_URL },
]

describe('the page head', () => {
  it('has the eyebrow, the title and the lead word for word', () => {
    expect(textOf(loadingHtml)).toContain('For water utilities')
    expect(headings(loadingHtml, 'h1')).toEqual(['Turn unknown lines into evidence your customers send you'])
    expect(loadingHtml).toContain(
      escaped(
        "Your inventory is public, but most customers never find it, and few know how to check the pipe at their meter. Aavi puts your own record in front of each customer in plain words, walks them through EPA's check at the meter, and hands you their answer in one format.",
      ),
    )
  })

  it('has a primary button to #bring and a quiet link to the cities', () => {
    const bring = anchorTo(loadingHtml, 'Bring Aavi to your city')
    expect(bring.href).toBe('#bring')
    expect(attr(bring.open, 'class')).toBe('ap-button')
    expect(hasAttr(bring.open, 'target')).toBe(false)
    const cities = anchorTo(loadingHtml, 'See the cities live')
    expect(cities.href).toBe('/cities')
    expect(attr(cities.open, 'class')).toBe('ap-button ap-button--quiet')
  })
})

describe('the headings', () => {
  it('read in the order of the design spec', () => {
    expect(headings(loadingHtml, 'h2')).toEqual([
      'Unknown is the expensive class',
      'What Aavi does for your customers',
      'What you get',
      'Also for landlords and sellers',
      'Bring Aavi to your city',
    ])
    expect(headings(loadingHtml, 'h3')).toEqual([
      'They type an address.',
      'They see your record, in plain words.',
      'If it says unknown, they check the pipe.',
      'Evidence in one format',
      'Fewer confused calls',
      'A daily watch on your feed',
      'Nothing to install',
      'Who pays',
    ])
  })
})

describe('section 1, unknown is the expensive class', () => {
  it('holds the two paragraphs and the rule link', () => {
    expect(loadingHtml).toContain(
      escaped(
        'Federal rules require every community water system to keep an inventory of the material of every service line, on both sides of the curb stop, and to make it public. Systems serving more than 50,000 people must put it online.',
      ),
    )
    expect(loadingHtml).toContain(
      escaped(
        'A line nobody can prove is lead or non-lead stays unknown. Finding out what an unknown line is made of often means sending a crew to dig.',
      ),
    )
  })

  it('shows the two cited numbers with their sentences', () => {
    const text = textOf(loadingHtml)
    expect(text).toContain('23.5 million')
    expect(text).toContain('US service lines had no known material when utilities first reported to EPA, about 1 in 4 of all lines reported.')
    expect(text).toContain('27%')
    expect(text).toContain(
      "of customers in Philadelphia Water Department's 2025 survey said they know how to check their own pipe's material at the meter.",
    )
  })

  it('shows a bar and the plain sentence for the live row while it loads, with no link yet', () => {
    expect(loadingHtml).toContain('class="ap-skel ap-util-skel"')
    expect(textOf(loadingHtml)).toContain('of the lines in the inventories Aavi reads are unknown today.')
    expect(loadingHtml).not.toContain("Aavi's daily count")
  })

  it('shows the live number, the grouped total and the link once the count is read', () => {
    expect(textOf(okHtml)).toContain('78.4%')
    expect(textOf(okHtml)).toContain('of the 1,234,567 lines in the 10 inventories Aavi reads are unknown today.')
    expect(okHtml).not.toContain('ap-skel')
    const link = anchorTo(okHtml, "Aavi's daily count")
    expect(link.href).toBe('/cities')
    expect(attr(link.open, 'class')).toBe('ap-cite')
    expect(hasAttr(link.open, 'target')).toBe(false)
  })

  it('leaves the live row out when the count could not be read', () => {
    expect(failedHtml).not.toContain('unknown today')
    expect(failedHtml).not.toContain('ap-skel')
    expect(failedHtml.match(/<li class="ap-util-stat"/g)).toHaveLength(2)
    expect(okHtml.match(/<li class="ap-util-stat"/g)).toHaveLength(3)
  })
})

describe('section 2, the three steps', () => {
  it('numbers the steps 1 to 3 and holds each description', () => {
    const circles = [...loadingHtml.matchAll(/<span class="ap-util-step-num"[^>]*>(\d)<\/span>/g)].map((m) => m[1])
    expect(circles).toEqual(['1', '2', '3'])
    const text = textOf(loadingHtml)
    expect(text).toContain(
      'Aavi checks it with the US Census geocoder and reads your published inventory for that one address, live. No upload, no account.',
    )
    expect(text).toContain(
      "Both sides of the line in EPA's four classes, with the raw value you published, the date and a link to your own page.",
    )
    expect(text).toContain(
      "EPA's coin and magnet steps at the meter, one question at a time, with photos. They download a one-page report with your self-report link on it.",
    )
  })

  it('starts with the rail empty and keeps it out of the reading order', () => {
    const open = /<div class="ap-util-steps"[^>]*>/.exec(loadingHtml)?.[0] ?? ''
    expect(open).not.toBe('')
    expect(hasAttr(open, 'data-filled')).toBe(false)
    expect(loadingHtml).toMatch(/<span class="ap-util-rail" aria-hidden="true">/)
  })
})

describe('section 3, what you get', () => {
  it('holds the four tiles with their sentences', () => {
    const text = textOf(loadingHtml)
    expect(text).toContain(
      'Every report holds the address, your record, each answer of the check, the photos and the date, laid out the same way, ready for your self-report form.',
    )
    expect(text).toContain(
      'Customers see what your record says, and where it came from, before they call. Aavi never calls an unknown line non-lead.',
    )
    expect(text).toContain(
      'The Crew App counts your inventory every day and marks a stale feed or a changed field list, so a broken link is found before customers find it.',
    )
    expect(text).toContain(
      'Aavi reads the inventory you already publish. Adding a city is one short spec file, checked by tests and sent as a pull request.',
    )
    expect(loadingHtml.match(/class="ap-tile ap-util-tile"/g)).toHaveLength(4)
  })
})

describe('section 4, landlords and sellers', () => {
  it('holds the lead sentence, both rules with their links, and the caution', () => {
    const text = textOf(loadingHtml)
    expect(text).toContain(
      'Some places now require the owner to tell a tenant or a buyer about a lead line. An answer with its source and date, plus a report from the meter, is a simple record to hand over.',
    )
    expect(text).toContain('Iowa: sellers must disclose a known lead service line, from 1 January 2026.')
    expect(text).toContain('Cincinnati: landlords must tell prospective tenants in writing before a lease is signed.')
    expect(text).toContain('Not legal advice. Check the rule where you live.')
  })
})

describe('section 5, bring Aavi to your city', () => {
  it('is the target of #bring and holds the sentence', () => {
    expect(loadingHtml).toMatch(/<section[^>]*\sid="bring"/)
    expect(textOf(loadingHtml)).toContain(
      "If your inventory is published online, Aavi can usually read it. Tell us which one, or add it yourself: a city is one spec file, and the repo's Kiro setup walks you through it.",
    )
  })
})

describe('section 6, who pays', () => {
  it('holds the paragraph', () => {
    expect(textOf(loadingHtml)).toContain(
      'Families never pay. The plan is for utilities, and owners under disclosure rules, to pay for the reports and the daily watch. Everything on this site is free during the Kiroween 2026 judging.',
    )
  })
})

describe('the links', () => {
  it('send every cited source and both city buttons to the address in the spec', () => {
    for (const { text, href } of EXTERNAL) expect(anchorTo(loadingHtml, text).href, text).toBe(href)
  })

  it('open every external link in a new tab with rel noopener noreferrer, the arrow and the hidden words', () => {
    const external = anchors(loadingHtml).filter((a) => a.href.startsWith('http'))
    expect(external).toHaveLength(EXTERNAL.length)
    for (const a of external) {
      expect(attr(a.open, 'target'), a.text).toBe('_blank')
      expect(attr(a.open, 'rel'), a.text).toBe('noopener noreferrer')
      expect(a.text.endsWith(ARROW_TEXT), a.text).toBe(true)
    }
  })

  it('gives the two city buttons the primary and the quiet look', () => {
    expect(attr(anchorTo(loadingHtml, 'Ask for your city').open, 'class')).toBe('ap-button')
    expect(attr(anchorTo(loadingHtml, 'Add it yourself').open, 'class')).toBe('ap-button ap-button--quiet')
  })

  it('keeps every other link on the site', () => {
    const internal = anchors(loadingHtml).filter((a) => !a.href.startsWith('http'))
    expect(internal.map((a) => a.href)).toEqual(['#bring', '/cities'])
  })
})

describe('the markup as a whole', () => {
  it('uses only ap- class names', () => {
    const names = [...loadingHtml.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(' ')).filter((n) => n !== '')
    expect(names.filter((n) => !n.startsWith('ap-'))).toEqual([])
  })

  it('holds no em-dash', () => {
    for (const markup of [loadingHtml, okHtml, failedHtml]) expect(markup).not.toContain(LONG_DASH)
  })

  it('sits inside the page frame, with the same words in the main part', () => {
    const page = renderToStaticMarkup(createElement(UtilitiesPage))
    const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'))
    expect(main).toContain('<main id="main"')
    expect(headings(main, 'h1')).toEqual(['Turn unknown lines into evidence your customers send you'])
    expect(headings(main, 'h2')).toHaveLength(5)
  })
})

describe('the route file', () => {
  const route = readFileSync(join(webRoot, 'app', 'utilities', 'page.tsx'), 'utf8')

  it('sets the title and the description', () => {
    expect(route).toContain("title: 'For utilities | Aavi'")
    expect(route).toContain(
      "Aavi puts a utility's own service line inventory in front of each customer, walks them through EPA's check at the meter, and hands the utility their answer in one format.",
    )
  })

  it('renders the page inside the site root', () => {
    expect(route).toMatch(/<SiteRoot>\s*<UtilitiesPage \/>\s*<\/SiteRoot>/)
  })
})

describe('readUnknownShare', () => {
  const saved = JSON.parse(readFileSync(join(webRoot, 'test', 'fixtures', 'live', 'cities.json'), 'utf8')) as {
    body: { cities: { days: { day: string; status: string; total: number | null; counts: { unknown: number } | null }[] }[] }
  }

  // Added up here from the raw reply, with no help from the model: the day with the latest date among the good ones.
  function handSum(cities: typeof saved.body.cities): { total: number; unknown: number; cities: number } {
    const sum = { total: 0, unknown: 0, cities: 0 }
    for (const city of cities) {
      const good = city.days.filter((d) => d.status === 'ok' && d.counts !== null && d.total !== null)
      const latest = good.reduce<(typeof good)[number] | null>((best, d) => (best === null || d.day > best.day ? d : best), null)
      if (latest === null || latest.counts === null || latest.total === null) continue
      sum.total += latest.total
      sum.unknown += latest.counts.unknown
      sum.cities += 1
    }
    return sum
  }

  it('gives the share of unknown lines across the saved reply, as a hand sum has it', () => {
    const hand = handSum(saved.body.cities)
    const read = readUnknownShare(saved.body)
    expect(hand.cities).toBe(10)
    expect(read).not.toBeNull()
    expect(read?.cities).toBe(hand.cities)
    expect(read?.total).toBe(hand.total)
    expect(read?.pct).toBeCloseTo((hand.unknown * 100) / hand.total, 10)
    expect(read?.pct).toBeGreaterThan(0)
    expect(read?.pct).toBeLessThan(100)
  })

  it('leaves a city with no good day out of the sum', () => {
    const body = structuredClone(saved.body)
    const first = body.cities[0]
    if (first === undefined) throw new Error('the saved reply holds no city')
    first.days = first.days.map((d) => ({ ...d, status: 'feed-error', total: null, counts: null }))
    const read = readUnknownShare(body)
    expect(read?.cities).toBe(handSum(saved.body.cities).cities - 1)
    expect(read?.total).toBe(handSum(body.cities).total)
  })

  it('gives null for a body that is not a list of cities, or a list with nothing to sum', () => {
    expect(readUnknownShare(null)).toBeNull()
    expect(readUnknownShare({})).toBeNull()
    expect(readUnknownShare({ cities: 'x' })).toBeNull()
    expect(readUnknownShare({ cities: [] })).toBeNull()
  })

  it('gives null when one field of one city is wrong, so no half number is shown', () => {
    const body = structuredClone(saved.body)
    const first = body.cities[0] as unknown as Record<string, unknown>
    first.stale = 'no'
    expect(readUnknownShare(body)).toBeNull()
  })

  it('gives null when no city has a good day', () => {
    const body = structuredClone(saved.body)
    for (const city of body.cities) city.days = city.days.map((d) => ({ ...d, status: 'feed-error', total: null, counts: null }))
    expect(readUnknownShare(body)).toBeNull()
  })
})
