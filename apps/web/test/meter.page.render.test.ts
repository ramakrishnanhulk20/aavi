// Covers the first paint of the meter page: the head, the rail, the first step with its safety note and its
// one button, and that nothing from the later steps is on the page yet. It renders to static markup, so it does
// not cover the hand-off read, the utility list, the photo picker, the step change, focus, or the download.
// Every expected line is typed here from the design spec.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ReducedMotionProvider } from '../src/ui/ReducedMotion'
import { MeterPage } from '../src/site/meter/MeterPage'

const html = renderToStaticMarkup(createElement(MeterPage))
const reducedHtml = renderToStaticMarkup(
  createElement(ReducedMotionProvider, { forced: true, children: createElement(MeterPage) }),
)

const LONG_DASH = String.fromCharCode(0x2014)

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

function elementWithClass(markup: string, name: string, className: string): string {
  const open = new RegExp(`<${name}\\s[^>]*class="([^"]*)"[^>]*>`, 'g')
  for (const match of markup.matchAll(open)) {
    if ((match[1] ?? '').split(' ').includes(className)) {
      const from = (match.index ?? 0) + match[0].length
      return markup.slice(from, markup.indexOf(`</${name}>`, from))
    }
  }
  throw new Error(`no <${name}> with class ${className}`)
}

describe('the page head', () => {
  it('shows the eyebrow, the title and the lead word for word', () => {
    expect(textOf(elementWithClass(html, 'p', 'ap-eyebrow'))).toBe('At the meter')
    expect(elementWithClass(html, 'h1', 'ap-page-title')).toBe('Check your pipe in two minutes')
    expect(elementWithClass(html, 'p', 'ap-page-lead')).toBe(
      escaped(
        'Find out what the pipe into your home is made of with a coin, a key or a magnet, the way EPA describes it. Answer one question at a time and get a one-page report to send to your utility.',
      ),
    )
  })

  it('has exactly one h1', () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1)
  })
})

describe('the first step', () => {
  it('asks Before you start in the focusable heading', () => {
    const heading = elementWithClass(html, 'h2', 'ap-h2')
    expect(heading).toBe('Before you start')
    expect(html).toMatch(/<h2[^>]*tabindex="-1"[^>]*>Before you start<\/h2>/)
  })

  it('shows the coin and magnet line, the careful tag and the safety text word for word', () => {
    expect(html).toContain(escaped('You need a coin or a key, and a magnet. A fridge magnet works.'))
    expect(elementWithClass(html, 'span', 'ap-tag--warn')).toBe('Careful')
    expect(html).toContain(
      escaped(
        "Scratch gently and never use anything sharp: you could puncture the pipe. EPA's guidance for utilities suggests wearing gloves.",
      ),
    )
    expect(html).toContain(escaped('Your answers and photos stay in this browser tab. Aavi keeps nothing.'))
  })

  it('has one answer button, Start the check, and no back button', () => {
    const buttons = [...html.matchAll(/<button[^>]*class="ap-meter-answer"[^>]*>([\s\S]*?)<\/button>/g)]
    expect(buttons).toHaveLength(1)
    expect(textOf(buttons[0]?.[1] ?? '')).toBe('Start the check→')
    expect(html).not.toContain('ap-meter-back')
  })

  it('waits for the browser to read the hand-off before it shows any address field', () => {
    expect(html).not.toContain('<input')
    expect(html).not.toContain('<select')
    expect(html).toContain('ap-meter-slot')
  })

  it('holds nothing from the later steps', () => {
    expect(html).not.toContain('Can you find your water meter?')
    expect(html).not.toContain('Download your report')
    expect(html).not.toContain('MAY BE LEAD')
  })
})

describe('the progress', () => {
  it('lists the eight steps in order with the first as the current one', () => {
    const rail = elementWithClass(html, 'ol', 'ap-meter-rail')
    const names = [...rail.matchAll(/<span class="ap-meter-rail-name">([^<]*)<\/span>/g)].map((m) => m[1])
    expect(names).toEqual([
      'Before you start',
      'Find the meter',
      'Find the pipe',
      'Look at it',
      'Scratch test',
      'Magnet test',
      'Photos',
      'Your result',
    ])
    const items = [...rail.matchAll(/<li[^>]*>/g)].map((m) => m[0])
    expect(items).toHaveLength(8)
    expect(items[0]).toContain('aria-current="step"')
    expect(items[0]).toContain('data-state="current"')
    expect(items.slice(1).every((tag) => !tag.includes('aria-current') && tag.includes('data-state="future"'))).toBe(true)
  })

  it('shows the small-screen bar at step 1 of 8 with an eighth filled', () => {
    expect(textOf(elementWithClass(html, 'p', 'ap-fine'))).toBe('Step 1 of 8')
    expect(html).toContain('class="ap-meter-fill" style="width:12.5%"')
  })
})

describe('the page frame', () => {
  it('sits inside the main landmark with the Check your pipe link marked as the current page', () => {
    expect(html).toContain('<main id="main">')
    const links = [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)]
    expect(links).toHaveLength(1)
    expect(textOf(links[0]?.[1] ?? '')).toContain('Check your pipe')
  })

  it('marks the page reduced when the setting is forced', () => {
    expect(reducedHtml).toContain('data-motion="reduced"')
    expect(html).not.toContain('data-motion=')
  })
})

describe('the words the page never uses', () => {
  it('holds no em-dash and none of the banned words', () => {
    expect(html).not.toContain(LONG_DASH)
    expect(html).not.toMatch(/\b(lead-free|seamless|robust|leverage|unlock|empower)\b/i)
  })

  it('never says the pipe is lead before a check was made', () => {
    expect(html).not.toMatch(/is made of lead|is lead\b/i)
  })
})
