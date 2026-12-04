// Does not cover: the menu opening and closing (Escape, a click outside, an item click), Lenis, how a browser lays
// the footer out at 375px, or the CSS itself beyond the presence of each rule. It renders to static markup, so it
// checks the words, the links and the attributes of the first paint only. Every expected line of copy is typed
// here from the design spec.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PageFrame } from '../src/site/PageFrame'
import { SiteFooter } from '../src/site/SiteFooter'
import { SiteHeader } from '../src/site/SiteHeader'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const GITHUB = 'https://github.com/ramakrishnanhulk20/aavi'
const CREW = 'https://github.com/ramakrishnanhulk20/aavi-watch'
const ADD_CITY = `${GITHUB}#add-your-city-with-kiro`
const LONG_DASH = String.fromCharCode(0x2014)

const footerHtml = renderToStaticMarkup(createElement(SiteFooter))
const pageHtml = renderToStaticMarkup(
  createElement(PageFrame, { current: 'cities', children: createElement('p', { id: 'child' }, 'Page body') }),
)
const homeHeaderHtml = renderToStaticMarkup(createElement(SiteHeader, { onLookUp: () => undefined, current: 'home' }))
const bareHeaderHtml = renderToStaticMarkup(createElement(SiteHeader, { onLookUp: () => undefined }))

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : (found[1] ?? null)
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

interface Anchor {
  open: string
  inner: string
}

function anchorsIn(markup: string): Anchor[] {
  return [...markup.matchAll(/<a(?=[\s>])([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({ open: `<a${m[1] ?? ''}>`, inner: m[2] ?? '' }))
}

function elementWithClass(markup: string, name: string, className: string): { open: string; inner: string } {
  const opens = markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
  const open = opens.find((tag) => (attr(tag, 'class') ?? '').split(' ').includes(className))
  if (open === undefined) throw new Error(`no <${name}> with class ${className}`)
  const from = markup.indexOf(open) + open.length
  return { open, inner: markup.slice(from, markup.indexOf(`</${name}>`, from)) }
}

const COLUMNS: { heading: string; links: { label: string; href: string; external: boolean }[] }[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Look up an address', href: '/#lookup', external: false },
      { label: 'Check your pipe', href: '/meter', external: false },
      { label: 'Cities', href: '/cities', external: false },
      { label: 'Accuracy', href: '/accuracy', external: false },
    ],
  },
  {
    heading: 'For utilities',
    links: [
      { label: 'For utilities', href: '/utilities', external: false },
      { label: 'Add your city', href: ADD_CITY, external: true },
      { label: 'Docs', href: '/docs', external: false },
    ],
  },
  {
    heading: 'Open source',
    links: [
      { label: 'Aavi on GitHub', href: GITHUB, external: true },
      { label: 'Crew App on GitHub', href: CREW, external: true },
      { label: 'MIT license', href: `${GITHUB}/blob/main/LICENSE`, external: true },
    ],
  },
]

describe('the footer', () => {
  const footer = elementWithClass(footerHtml, 'footer', 'ap-footer')

  it('is a footer landmark with the three navigation columns, each named by its heading', () => {
    const navs = footer.inner.match(/<nav(?=[\s>])[^>]*>/g) ?? []
    expect(navs.map((tag) => attr(tag, 'aria-label'))).toEqual(COLUMNS.map((column) => column.heading))
    for (const column of COLUMNS) {
      expect(footer.inner).toContain(`>${escaped(column.heading)}</p>`)
    }
  })

  it('holds every link label with its href, in column order', () => {
    const anchors = anchorsIn(footer.inner)
    const wanted = COLUMNS.flatMap((column) => column.links)
    const brand = anchors.find((anchor) => attr(anchor.open, 'class') === 'ap-brand')
    expect(attr(brand?.open ?? '', 'href')).toBe('/')
    expect(textOf(brand?.inner ?? '')).toBe('Aavi')
    const columnLinks = anchors.filter((anchor) => anchor !== brand)
    expect(columnLinks.map((anchor) => attr(anchor.open, 'href'))).toEqual(wanted.map((link) => link.href))
    columnLinks.forEach((anchor, index) => {
      const link = wanted[index]
      expect(textOf(anchor.inner).replace(' ↗', '').replace(' (opens in a new tab)', ''), link?.label).toBe(escaped(link?.label ?? ''))
    })
  })

  it('opens each external link in a new tab with rel noopener noreferrer, and no internal one', () => {
    const wanted = COLUMNS.flatMap((column) => column.links)
    for (const link of wanted) {
      const anchor = anchorsIn(footer.inner).find((found) => attr(found.open, 'href') === link.href)
      expect(anchor, link.label).toBeDefined()
      if (link.external) {
        expect(attr(anchor?.open ?? '', 'target'), link.label).toBe('_blank')
        expect(attr(anchor?.open ?? '', 'rel'), link.label).toBe('noopener noreferrer')
        expect(anchor?.inner, link.label).toContain('<span aria-hidden="true"> ↗</span>')
        expect(anchor?.inner, link.label).toContain(' (opens in a new tab)')
      } else {
        expect(attr(anchor?.open ?? '', 'target'), link.label).toBeNull()
      }
    }
  })

  it('says what Aavi is, what the name means, and what it is not', () => {
    const text = textOf(footer.inner)
    expect(text).toContain(
      escaped(
        "Aavi reads each water utility's own public record of the pipe to your home and shows it in plain words, with the source and the date. Free for families. Nothing saved.",
      ),
    )
    expect(text).toContain('Aavi (AH-vee) is Tamil for steam, and for ghost.')
    expect(text).toContain(escaped("Aavi shows what a utility's record says. It is not a water test and not medical advice."))
    expect(text).toContain('Built for Kiroween 2026')
  })

  it('holds no em-dash and no class outside the ap- family', () => {
    expect(footerHtml).not.toContain(LONG_DASH)
    const names = [...footerHtml.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(' ')).filter((n) => n !== '')
    expect(names.filter((n) => !n.startsWith('ap-'))).toEqual([])
  })
})

describe('the page frame', () => {
  const header = elementWithClass(pageHtml, 'header', 'ap-header')

  it('puts the header, then the main landmark holding the page, then the footer', () => {
    const order = ['class="ap-header"', '<main id="main">', 'id="child"', 'class="ap-footer"'].map((needle) => pageHtml.indexOf(needle))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(textOf(pageHtml)).toContain('Page body')
  })

  it('has the page root with no motion mark when motion is allowed', () => {
    expect(attr(elementWithClass(pageHtml, 'div', 'ap-page').open, 'data-motion')).toBeNull()
  })

  it('marks exactly the Cities link as the current page', () => {
    const anchors = anchorsIn(header.inner)
    const current = anchors.filter((anchor) => attr(anchor.open, 'aria-current') !== null)
    expect(current).toHaveLength(1)
    expect(attr(current[0]?.open ?? '', 'aria-current')).toBe('page')
    expect(textOf(current[0]?.inner ?? '')).toBe('Cities')
    expect(attr(current[0]?.open ?? '', 'href')).toBe('/cities')
  })

  it('links the brand to the home page, not to #top, and lists every nav link plus GitHub', () => {
    const anchors = anchorsIn(header.inner)
    const brand = anchors.find((anchor) => attr(anchor.open, 'class') === 'ap-brand')
    expect(attr(brand?.open ?? '', 'href')).toBe('/')
    const nav = elementWithClass(header.inner, 'nav', 'ap-nav')
    const links = anchorsIn(nav.inner)
    expect(links.map((anchor) => attr(anchor.open, 'href'))).toEqual(['/cities', '/meter', '/accuracy', '/utilities', '/docs', GITHUB])
    expect(links.map((anchor) => textOf(anchor.inner).replace(/\s?↗/, '').replace(' (opens in a new tab)', ''))).toEqual([
      'Cities',
      'Check your pipe',
      'Accuracy',
      'For utilities',
      'Docs',
      'GitHub',
    ])
    expect(links.every((anchor) => (attr(anchor.open, 'class') ?? '') === 'ap-nav-link')).toBe(true)
  })
})

describe('the menu button', () => {
  const header = elementWithClass(pageHtml, 'header', 'ap-header')

  it('is closed on first paint, with the label, the expanded state and the panel it controls', () => {
    const button = elementWithClass(header.inner, 'button', 'ap-menu-button')
    expect(attr(button.open, 'type')).toBe('button')
    expect(attr(button.open, 'aria-label')).toBe('Open menu')
    expect(attr(button.open, 'aria-expanded')).toBe('false')
    expect(attr(button.open, 'aria-controls')).toBe('ap-menu')
    expect(button.inner).toContain('viewBox="0 0 24 24"')
    expect(button.inner).toContain('M4 8h16 M4 16h16')
    expect(pageHtml).not.toContain('id="ap-menu"')
  })

  it('sits before the theme switch, inside the right side of the bar', () => {
    const right = elementWithClass(header.inner, 'div', 'ap-header-right')
    expect(right.inner.indexOf('ap-menu-button')).toBeGreaterThanOrEqual(0)
    expect(right.inner.indexOf('ap-menu-button')).toBeLessThan(right.inner.indexOf('ap-theme'))
    expect(right.inner.indexOf('ap-theme')).toBeLessThan(right.inner.indexOf('ap-cta'))
  })
})

describe('the brand link by page', () => {
  it('goes to #top on the home page and to / without it', () => {
    const home = elementWithClass(homeHeaderHtml, 'a', 'ap-brand')
    const bare = elementWithClass(bareHeaderHtml, 'a', 'ap-brand')
    expect(attr(home.open, 'href')).toBe('#top')
    expect(attr(bare.open, 'href')).toBe('/')
  })

  it('marks no nav link as current on the home page', () => {
    expect(homeHeaderHtml).not.toContain('aria-current')
  })
})

describe('the style files', () => {
  const pages = readFileSync(join(webRoot, 'src', 'site', 'pages.css'), 'utf8')
  const shell = readFileSync(join(webRoot, 'src', 'site', 'shell.css'), 'utf8')

  it('pages.css defines every page primitive', () => {
    const names = [
      '.ap-wrap',
      '.ap-page-head',
      '.ap-eyebrow',
      '.ap-page-title',
      '.ap-page-lead',
      '.ap-section',
      '.ap-h2',
      '.ap-h3',
      '.ap-text',
      '.ap-muted',
      '.ap-fine',
      '.ap-mono',
      '.ap-panel',
      '.ap-tile',
      '.ap-tile--link',
      '.ap-button',
      '.ap-button--quiet',
      '.ap-button--small',
      '.ap-cite',
      '.ap-tag',
      '.ap-tag--ok',
      '.ap-tag--warn',
      '.ap-tag--bad',
      '.ap-tag--quiet',
      '.ap-tag--lead',
      '.ap-tag--grr',
      '.ap-tag--unknown',
      '.ap-tag--nonlead',
      '.ap-table-wrap',
      '.ap-table',
      '.ap-skel',
    ]
    for (const name of names) expect(pages, name).toContain(name)
  })

  it('shell.css moves the desktop nav to 1100px with a more specific selector than site.css', () => {
    expect(shell).toContain('.ap-header .ap-nav')
    expect(shell).toContain('min-width: 1100px')
  })

  it('holds no em-dash', () => {
    expect(pages).not.toContain(LONG_DASH)
    expect(shell).not.toContain(LONG_DASH)
  })
})
