// Does not cover: the pipe pulse and the arrow moving on hover, the scroll reveals, how a browser lays out the
// grids, or the page at 375px. It renders to static markup, so it checks the words, the order, the links and the
// attributes of the first paint only. Every expected line of copy is typed here from the design spec.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CountBody } from '../src/client/types'
import { HomeSections } from '../src/site/HomeSections'
import type { Load } from '../src/ui/countModel'
import { readLiveByName } from './helpers/liveFixtures'

const count = readLiveByName('count').body as CountBody

function render(load: Load<CountBody>): string {
  return renderToStaticMarkup(createElement(HomeSections, { count: load }))
}

const loadingHtml = render({ status: 'loading' })
const okHtml = render({ status: 'ok', value: count })
const failedHtml = render({ status: 'failed' })

const LONG_DASH = String.fromCharCode(0x2014)

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

function openTags(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : (found[1] ?? null)
}

// The inside of the first element of this tag with this id. The three sections never nest, so the first
// closing tag after the id is the section's own.
function sectionById(markup: string, id: string): string {
  const open = openTags(markup, 'section').find((tag) => attr(tag, 'id') === id)
  if (open === undefined) throw new Error(`no <section> with id ${id}`)
  const from = markup.indexOf(open) + open.length
  return markup.slice(from, markup.indexOf('</section>', from))
}

// The number rows hold no nested div, so the first closing div is the row's own.
function rowsOf(markup: string): string[] {
  return [...markup.matchAll(/<div[^>]*class="ap-hs-row"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1] ?? '')
}

function paragraphs(markup: string, className: string): string[] {
  return [...markup.matchAll(new RegExp(`<p[^>]*class="(?:[^"]* )?${className}(?: [^"]*)?"[^>]*>([\\s\\S]*?)</p>`, 'g'))].map((m) => m[1] ?? '')
}

function hrefs(markup: string): string[] {
  return openTags(markup, 'a').map((tag) => attr(tag, 'href') ?? '')
}

const EPIC = 'https://www.policyinnovation.org/insights/what-best-available-data-tells-us-about-lead-service-lines'
const PHILLY = 'https://water.phila.gov/blog/another-year-of-pwd-customer-survey-results/'
const EPA_LSL = 'https://www.epa.gov/ground-water-and-drinking-water/lead-service-lines'
const CDC = 'https://www.cdc.gov/lead-prevention/about/index.html'

const GROUPED_TOTAL = '253,960'
const LIVE_SENTENCE = `of ${count.name}'s ${GROUPED_TOTAL} service lines are unknown in its own record today.`

describe('the saved count this file starts from', () => {
  it('is the Detroit count with 203,289 unknown lines of 253,960', () => {
    expect(count.source).toBe('detroit')
    expect(count.total).toBe(253960)
    expect(count.counts.unknown).toBe(203289)
  })
})

describe('the three sections', () => {
  it('come in order with their ids, inside the page width, each with its own heading', () => {
    const order = ['id="problem"', 'id="how"', 'id="next"'].map((needle) => okHtml.indexOf(needle))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    for (const id of ['problem', 'how', 'next']) {
      const tag = openTags(okHtml, 'section').find((t) => attr(t, 'id') === id) ?? ''
      expect((attr(tag, 'class') ?? '').split(' ')).toEqual(expect.arrayContaining(['ap-wrap', 'ap-section']))
    }
    expect(openTags(okHtml, 'h2')).toHaveLength(3)
  })
})

describe('the problem section', () => {
  const problem = sectionById(okHtml, 'problem')

  it('opens with its eyebrow, its headline and its lead-in, word for word', () => {
    expect(textOf(problem)).toContain('Why this exists')
    const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(problem)?.[1] ?? ''
    expect(h2).toBe(escaped('Most families do not know what their water pipe is made of. Often, neither does the city.'))
    expect(problem).toContain(
      escaped(
        'Since October 2024 every US water utility has had to keep a public record of what each service line is made of. Millions of those lines say unknown. The records are public, but they sit in map apps and spreadsheets that most parents never find.',
      ),
    )
  })

  it('quotes the CDC in a figure, with the source in the caption', () => {
    const figure = /<figure[^>]*>([\s\S]*?)<\/figure>/.exec(problem)?.[1] ?? ''
    expect(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/.exec(figure)?.[1]).toBe(
      'No safe blood lead level in children has been identified.',
    )
    const caption = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/.exec(figure)?.[1] ?? ''
    expect(hrefs(caption)).toEqual([CDC])
    expect(textOf(caption)).toContain('CDC')
  })

  it('shows four number rows once the count has loaded, in order', () => {
    const rows = rowsOf(problem)
    expect(rows).toHaveLength(4)
    expect(paragraphs(rows[0] ?? '', 'ap-hs-number')).toEqual(['23.5 million'])
    expect(paragraphs(rows[1] ?? '', 'ap-hs-number')).toEqual(['4 million'])
    expect(paragraphs(rows[2] ?? '', 'ap-hs-number')).toEqual(['80.0%'])
    expect(paragraphs(rows[3] ?? '', 'ap-hs-number')).toEqual(['27%'])
  })

  it('writes each sentence and source word for word', () => {
    const rows = rowsOf(problem)
    expect(paragraphs(rows[0] ?? '', 'ap-hs-sentence')).toEqual([
      'US service lines had no known material when utilities first reported to EPA, about 1 in 4 of all lines.',
    ])
    expect(textOf(rows[0] ?? '')).toContain('Environmental Policy Innovation Center, from EPA data')
    expect(hrefs(rows[0] ?? '')).toEqual([EPIC])
    expect(paragraphs(rows[1] ?? '', 'ap-hs-sentence')).toEqual(["lead service lines are still in the ground, by EPA's estimate."].map(escaped))
    expect(hrefs(rows[1] ?? '')).toEqual([EPA_LSL])
    expect(textOf(paragraphs(rows[1] ?? '', 'ap-hs-source').join(''))).toContain('EPA')
    expect(paragraphs(rows[3] ?? '', 'ap-hs-sentence')).toEqual([
      escaped("of Philadelphia Water Department customers surveyed in 2025 said they know how to check their own pipe's material at the meter."),
    ])
    expect(textOf(rows[3] ?? '')).toContain('Philadelphia Water Department')
    expect(hrefs(rows[3] ?? '')).toEqual([PHILLY])
  })

  it('writes the live row from the saved count: the unknown share to one decimal, the name and the grouped total', () => {
    const live = rowsOf(problem)[2] ?? ''
    expect(paragraphs(live, 'ap-hs-sentence')).toEqual([escaped(LIVE_SENTENCE)])
    expect(hrefs(live)).toEqual(['/cities'])
    expect(textOf(live)).toContain('See every city')
    expect(live).not.toContain('ap-skel')
  })

  it('rounds the live share to one decimal', () => {
    const third = render({
      status: 'ok',
      value: { ...count, total: 3, counts: { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 1, 'non-lead': 2 } },
    })
    expect(paragraphs(rowsOf(sectionById(third, 'problem'))[2] ?? '', 'ap-hs-number')).toEqual(['33.3%'])
  })

  it('shows a placeholder bar in place of the live row while the count loads, and no live number', () => {
    const loading = sectionById(loadingHtml, 'problem')
    const rows = rowsOf(loading)
    expect(rows).toHaveLength(4)
    expect((rows[2] ?? '').match(/ap-skel/g)).toHaveLength(2)
    expect(paragraphs(rows[2] ?? '', 'ap-hs-number')).toEqual([])
    expect(loading).not.toContain('See every city')
    expect(textOf(loading)).not.toContain('service lines are unknown')
  })

  it('leaves the live row out when the count failed', () => {
    const failed = sectionById(failedHtml, 'problem')
    const rows = rowsOf(failed)
    expect(rows).toHaveLength(3)
    expect(rows.map((row) => paragraphs(row, 'ap-hs-number').join(''))).toEqual(['23.5 million', '4 million', '27%'])
    expect(failed).not.toContain('See every city')
    expect(failed).not.toContain('ap-skel')
  })
})

describe('the how section', () => {
  const how = sectionById(okHtml, 'how')

  it('has its eyebrow and its headline', () => {
    expect(textOf(how)).toContain('How Aavi answers')
    const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(how)?.[1] ?? ''
    expect(h2).toBe(escaped("One address, the utility's own record, in about three seconds"))
  })

  it('shows four steps, numbered 1 to 4, with their titles and text word for word', () => {
    const titles = [...how.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => m[1] ?? '')
    expect(titles).toEqual(
      ['You type an address', 'The US Census finds it', "Your utility's record is read live", 'You see both sides, in EPA\'s four classes'].map(escaped),
    )
    const texts = paragraphs(how, 'ap-hs-step-text')
    expect(texts).toEqual(
      [
        'Nothing is saved. The address is used once, for this one lookup.',
        'Aavi checks the address with the Census geocoder. If it could be two places, Aavi asks which one. It never guesses.',
        "Aavi asks the utility's own published inventory about that one address, at that moment.",
        'Lead, galvanized requiring replacement, unknown or non-lead, with the raw value, the date and a link to the source.',
      ].map(escaped),
    )
    const markers = [...how.matchAll(/<div[^>]*class="ap-hs-marker"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1] ?? '')
    expect(markers).toEqual(['1', '2', '3', '4'])
  })

  it('draws the pipe and its pulse as decoration hidden from readers, paused until the section is seen', () => {
    const pipe = openTags(how, 'div').find((tag) => (attr(tag, 'class') ?? '').split(' ').includes('ap-hs-pipe')) ?? ''
    expect(attr(pipe, 'aria-hidden')).toBe('true')
    expect(how).toContain('ap-hs-dot')
    const steps = openTags(how, 'div').find((tag) => (attr(tag, 'class') ?? '').split(' ').includes('ap-hs-steps')) ?? ''
    expect((attr(steps, 'class') ?? '').split(' ')).not.toContain('ap-hs-live')
  })

  it('links nowhere', () => {
    expect(hrefs(how)).toEqual([])
  })
})

describe('the next section', () => {
  const next = sectionById(okHtml, 'next')
  const tags = openTags(next, 'a')

  it('has three links, to the meter, the accuracy page and the utilities page, in that order', () => {
    expect(tags.map((tag) => attr(tag, 'href'))).toEqual(['/meter', '/accuracy', '/utilities'])
    for (const tag of tags) expect((attr(tag, 'class') ?? '').split(' ')).toContain('ap-tile--link')
  })

  it('writes the meter tile word for word, with its button and the valve mark hidden from readers', () => {
    const tile = /<a[^>]*href="\/meter"[^>]*>([\s\S]*?)<\/a>/.exec(next)?.[1] ?? ''
    expect(textOf(tile)).toContain('At the meter')
    expect(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(tile)?.[1]).toBe('Record says unknown? Find out yourself in two minutes.')
    expect(tile).toContain(escaped("EPA's coin and magnet check, one question at a time, with a one-page report for your utility."))
    expect(tile).toMatch(/<span[^>]*class="ap-button"[^>]*>Check your pipe <span[^>]*aria-hidden="true"[^>]*>→<\/span><\/span>/)
    expect(tile).toMatch(/<svg[^>]*width="96"[^>]*height="56"[^>]*aria-hidden="true"/)
  })

  it('writes the two small tiles word for word, each with an arrow that moves on hover', () => {
    const accuracy = /<a[^>]*href="\/accuracy"[^>]*>([\s\S]*?)<\/a>/.exec(next)?.[1] ?? ''
    expect(textOf(accuracy)).toBe(escaped("Check our work →Draw five random records from any city and see the raw value next to Aavi's class."))
    expect(accuracy).toContain('ap-hs-arrow')
    const utilities = /<a[^>]*href="\/utilities"[^>]*>([\s\S]*?)<\/a>/.exec(next)?.[1] ?? ''
    expect(textOf(utilities)).toBe(escaped('For utilities →Turn unknown lines into evidence your customers send you.'))
    expect(utilities).toContain('ap-hs-arrow')
  })
})

describe('every link on the sections', () => {
  const everything = [loadingHtml, okHtml, failedHtml]

  it('opens outside links in a new tab with rel noopener noreferrer, and keeps inside links in the tab', () => {
    for (const markup of everything) {
      const tags = openTags(markup, 'a')
      expect(tags.length).toBeGreaterThan(0)
      for (const tag of tags) {
        const href = attr(tag, 'href') ?? ''
        if (href.startsWith('https://')) {
          expect(attr(tag, 'target'), href).toBe('_blank')
          expect(attr(tag, 'rel'), href).toBe('noopener noreferrer')
        } else {
          expect(href.startsWith('/'), href).toBe(true)
          expect(attr(tag, 'target'), href).toBeNull()
        }
      }
    }
  })

  it('lists every outside address of the spec, and no other', () => {
    expect(hrefs(okHtml).filter((href) => href.startsWith('https://'))).toEqual([CDC, EPIC, EPA_LSL, PHILLY])
  })

  it('tells readers that an outside link opens in a new tab', () => {
    const outside = openTags(okHtml, 'a').filter((tag) => (attr(tag, 'href') ?? '').startsWith('https://')).length
    expect(okHtml.match(/ \(opens in a new tab\)/g)).toHaveLength(outside)
  })
})

describe('the markup as a whole', () => {
  it('uses only ap- class names, so no older rule can reach it', () => {
    for (const markup of [loadingHtml, okHtml, failedHtml]) {
      const names = [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(' ')).filter((n) => n !== '')
      expect(names.filter((n) => !n.startsWith('ap-'))).toEqual([])
    }
  })

  it('holds no em-dash', () => {
    for (const markup of [loadingHtml, okHtml, failedHtml]) expect(markup).not.toContain(LONG_DASH)
  })

  it('holds none of the banned words, and the word safe only inside the CDC quote', () => {
    for (const markup of [loadingHtml, okHtml, failedHtml]) {
      expect(markup).not.toMatch(/\b(no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i)
      const withoutQuote = markup.replace(/<blockquote[\s\S]*?<\/blockquote>/g, '')
      expect(withoutQuote).not.toMatch(/\bsafe\b/i)
    }
  })

  it('marks the page the same way while loading and when loaded, so the first paint does not jump', () => {
    const shape = (markup: string) => openTags(markup, 'section').map((tag) => attr(tag, 'id'))
    expect(shape(loadingHtml)).toEqual(shape(okHtml))
    expect(shape(failedHtml)).toEqual(shape(okHtml))
  })
})
