// Does not cover: effects, the lookup round trip, Lenis, the theme switch click, the crossfade timer, how a browser
// paints the page, or the record window's own states. It renders to static markup, so it checks the words, the
// order and the attributes of the first paint only. Every expected line of copy is typed here from the design spec.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CitiesBody, CountBody, DataSource } from '../src/client/types'
import { initialHomeState } from '../src/ui/homeState'
import { ReducedMotionProvider } from '../src/ui/ReducedMotion'
import { EXAMPLES } from '../src/site/examples'
import { HeroLookup, badgeText, countSentence } from '../src/site/HeroLookup'
import { Homepage } from '../src/site/Homepage'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const fileChips = (JSON.parse(readFileSync(join(webRoot, 'scripts', 'fixture-entries.json'), 'utf8')) as {
  chips: { text: string; submits: string; ariaLabel: string }[]
}).chips

const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
const stubSource: DataSource = { lookup: () => never(), count: () => never(), cities: () => never() }

const html = renderToStaticMarkup(createElement(Homepage, { source: stubSource }))
const reducedHtml = renderToStaticMarkup(
  createElement(ReducedMotionProvider, {
    forced: true,
    children: createElement(Homepage, { source: stubSource }),
  }),
)

const LONG_DASH = String.fromCharCode(0x2014)

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function openTags(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : (found[1] ?? null)
}

function hasAttr(tag: string, name: string): boolean {
  return new RegExp(`\\s${name}(=|\\s|>|/)`, 'i').test(tag)
}

// The first element of this tag whose class list holds the class. None of the elements read this way
// nests its own kind, so the first closing tag is its own.
function elementWithClass(markup: string, name: string, className: string): { open: string; inner: string } {
  const open = openTags(markup, name).find((tag) => (attr(tag, 'class') ?? '').split(' ').includes(className))
  if (open === undefined) throw new Error(`no <${name}> with class ${className}`)
  const from = markup.indexOf(open) + open.length
  return { open, inner: markup.slice(from, markup.indexOf(`</${name}>`, from)) }
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

function spansIn(markup: string): string[] {
  return [...markup.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1] ?? '')
}

const LEAD_IN =
  "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home."
const PRIVACY = "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it."
const META = ["Your utility's own record", 'Read live', 'Free', 'Nothing saved']

describe('the top bar', () => {
  const header = elementWithClass(html, 'header', 'ap-header')

  it('holds the wordmark, linked to the top of the page', () => {
    const brand = elementWithClass(header.inner, 'a', 'ap-brand')
    expect(attr(brand.open, 'href')).toBe('#top')
    expect(textOf(brand.inner)).toBe('Aavi')
  })

  it('links to the cities and to GitHub in a new tab', () => {
    const links = openTags(header.inner, 'a')
    const cities = links.find((tag) => attr(tag, 'href') === '/cities')
    const github = links.find((tag) => attr(tag, 'href') === 'https://github.com/ramakrishnanhulk20/aavi')
    expect(cities).toBeDefined()
    expect(github).toBeDefined()
    expect(attr(github ?? '', 'target')).toBe('_blank')
    expect(attr(github ?? '', 'rel')).toBe('noopener noreferrer')
    expect(header.inner).toContain('Cities')
    expect(header.inner).toContain('GitHub')
    expect(header.inner).toContain(' (opens in a new tab)')
  })

  it('has the theme switch with both icons and its label', () => {
    const button = elementWithClass(header.inner, 'button', 'ap-theme')
    expect(attr(button.open, 'aria-label')).toBe('Switch between light and dark mode')
    expect(attr(button.open, 'type')).toBe('button')
    expect(button.inner.match(/<svg/g)).toHaveLength(2)
  })

  it('has the look up button with its long and short words', () => {
    const button = elementWithClass(header.inner, 'button', 'ap-cta')
    expect(attr(button.open, 'type')).toBe('button')
    expect(button.inner).toContain('Look up an address')
    expect(button.inner).toContain('>Look up<')
  })
})

describe('the hero text', () => {
  it('reads the headline in two lines, with both chips hidden from readers', () => {
    const h1 = elementWithClass(html, 'h1', 'ap-title')
    const text = textOf(h1.inner)
    expect(text).toContain('Is there lead')
    expect(text).toContain('in the pipe')
    expect(text).toContain('to your home?')
    expect(h1.inner.match(/class="ap-title-line"/g)).toHaveLength(2)
    expect(elementWithClass(h1.inner, 'span', 'ap-chip-mat').open).toContain('aria-hidden="true"')
    expect(elementWithClass(h1.inner, 'span', 'ap-chip-rec').open).toContain('aria-hidden="true"')
  })

  it('shows the badge without a count while the cities load', () => {
    const badge = elementWithClass(html, 'p', 'ap-badge')
    expect(badge.inner).toBe(`<span class="ap-badge-tag">LIVE</span><span>${escaped("Reads US water utilities' own records")}</span>`)
  })

  it('shows the lead-in and the privacy note word for word', () => {
    expect(elementWithClass(html, 'p', 'ap-lead').inner).toBe(escaped(LEAD_IN))
    expect(elementWithClass(html, 'p', 'ap-privacy').inner).toBe(escaped(PRIVACY))
  })

  it('shows the four facts in order, with a mark before each but the first', () => {
    const row = elementWithClass(html, 'ul', 'ap-meta')
    expect(attr(row.open, 'role')).toBe('list')
    expect(spansIn(row.inner)).toEqual(META.map(escaped))
    expect(row.inner.match(/<svg/g)).toHaveLength(3)
  })

  it('shows no count sentence for readers before the count loads', () => {
    expect(html).not.toContain('lead service lines.')
  })
})

function citiesOf(n: number): CitiesBody {
  return { cities: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, name: `Utility ${i}`, city: `City ${i}` })) }
}

function countOf(lead: number): CountBody {
  return {
    source: 'k0',
    name: 'Utility 0',
    askedAt: '2026-12-04T09:00:00Z',
    asOf: 'date not published',
    total: 100,
    counts: { lead, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 100 - lead },
    basis: 'record',
    version: 'test',
  }
}

function heroWith(cities: CitiesBody | null, count: CountBody | null): string {
  return renderToStaticMarkup(
    createElement(HeroLookup, {
      state: initialHomeState,
      busy: false,
      count: count === null ? { status: 'loading' } : { status: 'ok', value: count },
      cities: cities === null ? { status: 'loading' } : { status: 'ok', value: cities },
      inputRef: null,
      dispatch: () => undefined,
    }),
  )
}

describe('the badge and the hidden count sentence', () => {
  it('names no number before the list loads, then counts the utilities', () => {
    expect(badgeText(undefined)).toBe("Reads US water utilities' own records")
    expect(badgeText(10)).toBe("Reads 10 US water utilities' own records")
  })

  it('reads in the singular for exactly one utility', () => {
    expect(badgeText(1)).toBe("Reads 1 US water utility's own records")
  })

  it('shows the plural badge for ten utilities and the singular badge for one, in the markup', () => {
    const ten = elementWithClass(heroWith(citiesOf(10), null), 'p', 'ap-badge')
    const one = elementWithClass(heroWith(citiesOf(1), null), 'p', 'ap-badge')
    expect(textOf(ten.inner)).toBe(escaped("LIVEReads 10 US water utilities' own records"))
    expect(textOf(one.inner)).toBe(escaped("LIVEReads 1 US water utility's own records"))
  })

  it('groups the lead count and uses the singular for exactly one lead line', () => {
    expect(countSentence('Detroit', 16937, '2026-12-04T05:47:29Z')).toBe(
      "Detroit's own record lists 16,937 lead service lines, read live from the utility at 05:47 UTC.",
    )
    expect(countSentence('Detroit', 1, '2026-12-04T05:47:29Z')).toBe(
      "Detroit's own record lists 1 lead service line, read live from the utility at 05:47 UTC.",
    )
  })

  it('pads the hour and the minute to two digits, in UTC', () => {
    expect(countSentence('Detroit', 2, '2026-12-04T00:07:00Z')).toBe(
      "Detroit's own record lists 2 lead service lines, read live from the utility at 00:07 UTC.",
    )
    expect(countSentence('Detroit', 2, '2026-12-04T23:59:59+02:00')).toBe(
      "Detroit's own record lists 2 lead service lines, read live from the utility at 21:59 UTC.",
    )
  })

  it('leaves the time out when it does not read as a date', () => {
    expect(countSentence('Detroit', 16937, 'nonsense')).toBe("Detroit's own record lists 16,937 lead service lines.")
  })

  it('puts the count sentence in the markup once the count has loaded', () => {
    const markup = heroWith(citiesOf(10), countOf(1))
    expect(textOf(markup)).toContain(
      escaped("City 0's own record lists 1 lead service line, read live from the utility at 09:00 UTC."),
    )
  })

  it('dates the chip label with the time the number was read', () => {
    const label = elementWithClass(heroWith(citiesOf(10), countOf(1)), 'span', 'ap-rec-city')
    expect(label.inner).toBe('CITY 0 RECORD · 09:00 UTC')
    const undated = elementWithClass(heroWith(citiesOf(10), { ...countOf(1), askedAt: 'nonsense' }), 'span', 'ap-rec-city')
    expect(undated.inner).toBe('CITY 0 RECORD')
  })
})

describe('the record chip while the count loads', () => {
  const start = html.indexOf('<span class="ap-chip-rec"')
  const chip = html.slice(start, html.indexOf('</span></span></span>', start) + '</span></span></span>'.length)

  it('says READING and holds no digit', () => {
    expect(start).toBeGreaterThan(-1)
    expect(chip).toContain('READING')
    expect(chip).not.toMatch(/\d/)
  })
})

describe('the address box', () => {
  const input = openTags(html, 'input')[0] ?? ''

  it('ties the hidden label to the input', () => {
    const label = elementWithClass(html, 'label', 'ap-sr')
    expect(attr(label.open, 'for')).toBe('address')
    expect(label.inner).toBe('Your street address')
    expect(attr(input, 'id')).toBe('address')
  })

  it('gives the input the placeholder and the typing hints', () => {
    expect(openTags(html, 'input')).toHaveLength(1)
    expect(attr(input, 'class')).toBe('ap-input')
    expect(attr(input, 'placeholder')).toBe('Street address, city, state')
    expect(attr(input, 'autocomplete')).toBe('street-address')
    expect(attr(input, 'enterkeyhint')).toBe('search')
    expect(attr(input, 'maxlength')).toBe('100')
    expect(attr(input, 'type')).toBe('text')
    expect(attr(input, 'value')).toBe('')
  })

  it('starts without an error mark, a note or a busy bar', () => {
    expect(hasAttr(input, 'aria-invalid')).toBe(false)
    expect(hasAttr(input, 'aria-describedby')).toBe(false)
    expect(html).not.toContain('empty-note')
    expect(html).not.toContain('ap-bar')
  })

  it('shows the submit button as Look it up, enabled', () => {
    const button = elementWithClass(html, 'button', 'ap-submit')
    expect(attr(button.open, 'type')).toBe('submit')
    expect(hasAttr(button.open, 'disabled')).toBe(false)
    expect(button.inner).toBe('Look it up')
  })
})

describe('the example buildings', () => {
  const list = elementWithClass(html, 'ul', 'ap-example-list')
  const buttons = [...list.inner.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0])

  it('are the three chips of the entry file, character for character', () => {
    expect(EXAMPLES).toEqual(fileChips)
  })

  it('show three buttons with their text and aria-label', () => {
    expect(attr(list.open, 'role')).toBe('list')
    expect(buttons).toHaveLength(3)
    buttons.forEach((button, index) => {
      const example = EXAMPLES[index]
      expect(attr(button, 'type'), example?.text).toBe('button')
      expect(attr(button, 'class'), example?.text).toBe('ap-example')
      expect(attr(button, 'aria-label'), example?.text).toBe(escaped(example?.ariaLabel ?? ''))
      expect(spansIn(button), example?.text).toEqual([escaped(example?.text ?? '')])
      expect(button.match(/<svg/g), example?.text).toHaveLength(1)
    })
  })

  it('sit under the note that introduces them', () => {
    expect(elementWithClass(html, 'p', 'ap-examples-note').inner).toBe('Or try a public building:')
  })
})

describe('the page', () => {
  it('has the page root with no motion mark, then the bar, the hero, the window and the utility names in order', () => {
    const root = elementWithClass(html, 'div', 'ap-page').open
    expect(attr(root, 'class')).toBe('ap-page')
    expect(hasAttr(root, 'data-motion')).toBe(false)
    const order = ['class="ap-header"', 'id="top"', 'id="record"', 'id="cities"'].map((needle) => html.indexOf(needle))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('shows the utility names row as bars while the cities load', () => {
    const row = elementWithClass(html, 'section', 'ap-utilities')
    expect(textOf(row.inner)).toBe('Records from')
    expect(row.inner.match(/ap-utilities-bar/g)).toHaveLength(4)
  })

  it('uses only ap- class names, so no older rule can reach it', () => {
    const names = [...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(' ')).filter((n) => n !== '')
    expect(names.filter((n) => !n.startsWith('ap-'))).toEqual([])
  })

  it('marks the root reduced when the setting is forced', () => {
    expect(attr(elementWithClass(reducedHtml, 'div', 'ap-page').open, 'data-motion')).toBe('reduced')
  })

  it('shows the lead pipe first, and only it, in the first paint', () => {
    for (const markup of [html, reducedHtml]) {
      const layers = markup.match(/<g class="ap-chip-layer"[^>]*>/g) ?? []
      expect(layers).toHaveLength(3)
      expect(layers.map((tag) => hasAttr(tag, 'data-on'))).toEqual([true, false, false])
    }
  })
})

describe('the words the site never uses', () => {
  // A cited source's own sentence is quoted word for word, so only the site's own words are checked.
  it('holds none of the banned words outside a quoted source', () => {
    const ownWords = html.replace(/<blockquote[\s\S]*?<\/blockquote>/g, '')
    expect(ownWords).not.toMatch(/\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i)
  })

  it('holds no em-dash', () => {
    expect(html).not.toContain(LONG_DASH)
  })
})
