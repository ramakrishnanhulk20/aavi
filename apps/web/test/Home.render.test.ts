// Does not cover: effects, the lookup round trip, the camera, Lenis, the layout switch, or how a browser
// paints the page. It renders to static markup, so it checks the words, the order and the attributes of the
// first paint only. Every expected line of copy is typed here from item 7 of the brief.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import Page from '../app/page'
import type { DataSource } from '../src/client/types'
import { CHIPS, Home } from '../src/ui/Home'

interface Chip {
  text: string
  submits: string
  ariaLabel: string
}

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const fileChips = (JSON.parse(readFileSync(join(webRoot, 'scripts', 'fixture-entries.json'), 'utf8')) as { chips: Chip[] }).chips

const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
const stubSource: DataSource = { lookup: () => never(), count: () => never(), cities: () => never() }

const html = renderToStaticMarkup(createElement(Home, { source: stubSource }))

// Written from its code number so this file never holds the character itself.
const LONG_DASH = String.fromCharCode(0x2014)

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function openTags(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

// HTML attribute names are not case sensitive, and React writes a few of them as autoComplete or maxLength.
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
  const opens = openTags(markup, name)
  const open = opens.find((tag) => (attr(tag, 'class') ?? '').split(' ').includes(className))
  if (open === undefined) throw new Error(`no <${name}> with class ${className}`)
  const from = markup.indexOf(open) + open.length
  return { open, inner: markup.slice(from, markup.indexOf(`</${name}>`, from)) }
}

function spansIn(markup: string): string[] {
  return [...markup.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1] ?? '')
}

function withoutStyle(markup: string): string {
  return markup.replace(/ style="[^"]*"/g, '')
}

const LEAD_IN =
  "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home."
const PRIVACY = "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it."
const META = ["YOUR UTILITY'S OWN RECORD", 'READ LIVE', 'FREE', 'NOTHING SAVED']

describe('the first screen text', () => {
  it('writes the headline as three lines with LEAD in the outline word', () => {
    const h1 = elementWithClass(html, 'h1', 'headline')
    expect(attr(h1.open, 'class')).toBe('headline t-display-hero')
    expect(withoutStyle(h1.inner)).toBe(
      '<span class="headline-line">IS THERE <span class="outline-word">LEAD</span></span>' +
        '<span class="headline-line">IN THE PIPE</span>' +
        '<span class="headline-line">TO YOUR HOME?</span>',
    )
  })

  it('numbers the headline lines for the staggered rise', () => {
    const lines = openTags(html, 'span').filter((tag) => attr(tag, 'class') === 'headline-line')
    expect(lines.map((tag) => attr(tag, 'style'))).toEqual(['--i:0', '--i:1', '--i:2'])
  })

  it('shows the lead-in', () => {
    const lead = elementWithClass(html, 'p', 'lead-in')
    expect(attr(lead.open, 'class')).toBe('lead-in t-lead-in reveal-lead')
    expect(lead.inner).toBe(escaped(LEAD_IN))
  })

  it('shows the four metadata items in order, with a mark before each but the first', () => {
    const row = elementWithClass(html, 'ul', 'meta-row')
    expect(attr(row.open, 'role')).toBe('list')
    expect(spansIn(row.inner)).toEqual(META.map(escaped))
    expect(row.inner.match(/<svg/g)).toHaveLength(3)
    expect(row.inner.startsWith(`<li><span>${escaped(META[0] ?? '')}</span></li>`)).toBe(true)
  })

  it('shows the note above the chips and the privacy note', () => {
    expect(elementWithClass(html, 'p', 'examples-note').inner).toBe('Or try a public building:')
    expect(elementWithClass(html, 'p', 'privacy-note').inner).toBe(escaped(PRIVACY))
  })
})

describe('the form', () => {
  const input = openTags(html, 'input')[0] ?? ''

  it('ties the hidden label to the input by for and id', () => {
    const label = elementWithClass(html, 'label', 'sr-only')
    expect(attr(label.open, 'for')).toBe('address')
    expect(label.inner).toBe('Your street address')
    expect(attr(input, 'id')).toBe('address')
  })

  it('gives the input the placeholder and the typing hints', () => {
    expect(openTags(html, 'input')).toHaveLength(1)
    expect(attr(input, 'placeholder')).toBe('Street address, city, state')
    expect(attr(input, 'autocomplete')).toBe('street-address')
    expect(attr(input, 'enterkeyhint')).toBe('search')
    expect(attr(input, 'maxlength')).toBe('200')
    expect(attr(input, 'type')).toBe('text')
    expect(attr(input, 'value')).toBe('')
  })

  it('starts the input without an error mark', () => {
    expect(hasAttr(input, 'aria-invalid')).toBe(false)
    expect(hasAttr(input, 'aria-describedby')).toBe(false)
  })

  it('shows the button as Look it up, enabled', () => {
    const button = elementWithClass(html, 'button', 'btn-primary')
    expect(attr(button.open, 'type')).toBe('submit')
    expect(hasAttr(button.open, 'disabled')).toBe(false)
    expect(button.inner).toBe('Look it up')
  })

  it('shows no lookup bar, no status line and no form note in the first render', () => {
    expect(html).not.toContain('lookup-bar')
    expect(html).not.toContain('status-line')
    expect(html).not.toContain('form-note')
    expect(html).not.toContain('empty-note')
    expect(html).not.toContain('Type a street address first.')
    expect(html).not.toContain('Finding your address')
    expect(html).not.toContain('state-card')
  })
})

describe('the example buildings', () => {
  const list = elementWithClass(html, 'ul', 'chips')
  const buttons = [...list.inner.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0])

  it('holds the three chips of the entry file, in the same order and with the same three fields', () => {
    expect(fileChips).toHaveLength(3)
    expect(CHIPS).toEqual(fileChips)
  })

  it('shows three chip buttons whose text and aria-label are the file text and aria-label', () => {
    expect(attr(list.open, 'role')).toBe('list')
    expect(buttons).toHaveLength(3)
    buttons.forEach((button, index) => {
      const chip = fileChips[index]
      expect(attr(button, 'type'), chip?.text).toBe('button')
      expect(attr(button, 'class'), chip?.text).toBe('chip reveal-chip')
      expect(attr(button, 'style'), chip?.text).toBe(`--i:${index}`)
      expect(attr(button, 'aria-label'), chip?.text).toBe(escaped(chip?.ariaLabel ?? ''))
      expect(spansIn(button), chip?.text).toEqual([escaped(chip?.text ?? '')])
      expect(button.match(/<svg/g), chip?.text).toHaveLength(1)
    })
  })

  it('submits, for each chip, the full address of the file', () => {
    expect(CHIPS.map((c) => c.submits)).toEqual(fileChips.map((c) => c.submits))
  })
})

describe('the header and the strip', () => {
  const header = elementWithClass(html, 'header', 'site-header')

  it('holds the wordmark and the note, and nothing to click', () => {
    expect(spansIn(header.inner)).toEqual(['AAVI', 'AH-VEE', 'TAMIL FOR GHOST, AND FOR STEAM'])
    expect(header.inner).not.toMatch(/<nav[\s>]/)
    expect(header.inner).not.toMatch(/<a[\s>]/)
    expect(html).not.toMatch(/<nav[\s>]/)
  })

  it('shows the live count loading label and no percent in the strip', () => {
    const strip = html.slice(html.indexOf('class="billing'))
    expect(strip).toContain('READING THE LATEST COUNT')
    expect(strip).not.toContain('%')
  })

  it('shows no credits while the cities load', () => {
    expect(html).not.toContain('RECORDS FROM')
  })
})

describe('the scene and the root', () => {
  it('draws the scene svg, hidden from readers', () => {
    const scene = openTags(html, 'svg').find((tag) => attr(tag, 'class') === 'scene') ?? ''
    expect(scene).not.toBe('')
    expect(attr(scene, 'aria-hidden')).toBe('true')
  })

  it('hides the ghost canvas from readers', () => {
    expect(attr(openTags(html, 'canvas')[0] ?? '', 'aria-hidden')).toBe('true')
  })

  it('renders the root with no camera mark, no dim, no hydrated mark and nothing locked', () => {
    const root = elementWithClass(html, 'div', 'home').open
    expect(attr(root, 'class')).toBe('home')
    expect(html).not.toContain('data-camera')
    expect(hasAttr(root, 'data-motion')).toBe(false)
    expect(hasAttr(root, 'data-pipe')).toBe(false)
    expect(hasAttr(root, 'data-hydrated')).toBe(false)
    expect(openTags(html, 'div').some((tag) => hasAttr(tag, 'inert'))).toBe(false)
  })

  it('holds no answer panel before an answer', () => {
    expect(html).not.toContain('class="answer"')
    expect(html).not.toContain('Look up another address')
  })
})

describe('the words the site never uses', () => {
  it('holds none of the banned words', () => {
    expect(html).not.toMatch(/\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i)
  })

  it('holds no em-dash', () => {
    expect(html).not.toContain(LONG_DASH)
  })
})

describe('the root page', () => {
  it('renders the same first screen as Home', () => {
    const page = renderToStaticMarkup(createElement(Page))
    expect(withoutStyle(elementWithClass(page, 'h1', 'headline').inner)).toBe(
      withoutStyle(elementWithClass(html, 'h1', 'headline').inner),
    )
    expect(page).toBe(html)
  })
})
