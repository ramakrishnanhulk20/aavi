// Does not cover: clicks, focus, the entry animation, how the cards look, or replies the live site has
// not given. It reads the markup of the two panels for the saved live replies and a few typed ones.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AnswerBody, NonAnswer } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { AnswerPanel } from '../src/ui/AnswerPanel'
import { ReducedMotionProvider } from '../src/ui/ReducedMotion'
import { StateCard } from '../src/ui/StateCard'
import type { StateContext } from '../src/ui/stateCopy'
import { readLiveByName, readLiveLookups, stateOf } from './helpers/liveFixtures'

const noop = () => {}

// React writes text and attribute values with these five entities.
function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

function card(state: NonAnswer, context: StateContext = {}): string {
  return renderToStaticMarkup(createElement(StateCard, { state, context, onChoose: noop, onFix: noop }))
}

function cardReduced(state: NonAnswer): string {
  const inner = createElement(StateCard, { state, context: {}, onChoose: noop, onFix: noop })
  return renderToStaticMarkup(createElement(ReducedMotionProvider, { forced: true, children: inner }))
}

function panel(body: AnswerBody): string {
  return renderToStaticMarkup(createElement(AnswerPanel, { view: buildAnswerView(body), onAnother: noop }))
}

const savedState = (name: string) => readLiveByName(name).body as NonAnswer

// The text inside every button of one class, in page order.
function buttonsOf(html: string, className: string): string[] {
  const pattern = new RegExp(`<button[^>]*class="${className}"[^>]*>(.*?)</button>`, 'gs')
  return [...html.matchAll(pattern)].map((m) => m[1] ?? '')
}

function bodyParagraphs(html: string): string[] {
  return [...html.matchAll(/<p class="state-body t-body">(.*?)<\/p>/gs)].map((m) => m[1] ?? '')
}

function liveRegion(html: string): string {
  const found = /<div[^>]*aria-live="polite"[^>]*>(.*?)<\/div>/s.exec(html)
  if (found === null) throw new Error('no polite live region in the card')
  return found[1] ?? ''
}

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, ' ')
}

const MOTIF_PATH = 'M1 1 L12 7 L1 13 Z M23 1 L12 7 L23 13 Z'
const EVERY_SYSTEM =
  'Every US community water system must keep a record of its service lines, so your utility can tell you about yours.'
const RAISE_ONLY_NOTE = 'Extra detail. It can make the answer more serious, never less.'

describe('StateCard', () => {
  it('shows the saved not-found reply with its title and body, the title inside a polite live region', () => {
    const html = card(savedState('notfound-detroit'))
    expect(html).toContain('aria-labelledby="state-title"')
    const region = liveRegion(html)
    expect(region).toContain('id="state-title"')
    expect(region).toContain('The US Census could not find that address.')
    expect(html).toMatch(/<div[^>]*role="status"[^>]*>/)
    expect(html).toMatch(/<div[^>]*aria-atomic="true"[^>]*>/)
    expect(bodyParagraphs(html)).toEqual(['Check the spelling, and add the city, state and ZIP code.'])
    expect(html).not.toContain('<button')
    expect(html).not.toContain('<ul')
  })

  const plain: { name: string; state: NonAnswer; title: string; body: string }[] = [
    {
      name: 'no-exact-match',
      state: { state: 'no-exact-match' },
      title: "Your utility's list has no record for exactly this address.",
      body: 'That says nothing about the pipe, either way. Your utility can look it up for you.',
    },
    {
      name: 'could-not-confirm-unique-match',
      state: { state: 'could-not-confirm-unique-match' },
      title: 'Aavi could not narrow the record down to one home.',
      body: "Rather than risk showing you a neighbor's record, Aavi gives no answer. Your utility can look it up for you.",
    },
    {
      name: 'source-unavailable',
      state: { state: 'source-unavailable' },
      title: "Your utility's server did not answer.",
      body: 'Aavi gives no answer rather than a guess. Try again in a minute.',
    },
    {
      name: 'source-changed',
      state: { state: 'source-changed' },
      title: 'Your utility changed how it publishes this record.',
      body: 'Aavi stops answering for this utility until a person checks the change, so you never see a misread record.',
    },
    {
      name: 'refused with a wait of 30 seconds',
      state: { state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 },
      title: 'Too many lookups from your connection.',
      body: 'Wait about 30 seconds and try again.',
    },
    {
      name: 'refused with no wait given',
      state: { state: 'refused', reason: 'too-many-requests', retryAfterSeconds: null },
      title: 'Too many lookups from your connection.',
      body: 'Wait a minute and try again.',
    },
    {
      name: 'refused for another reason',
      state: { state: 'refused', reason: 'bad-request', retryAfterSeconds: null },
      title: 'Aavi could not read that request.',
      body: 'Reload the page and try again.',
    },
    {
      name: 'offline',
      state: { state: 'offline' },
      title: "Aavi's server did not answer.",
      body: 'Check your connection and try again.',
    },
    {
      name: 'unreadable',
      state: { state: 'unreadable' },
      title: 'Aavi got an answer it could not read.',
      body: 'Try again. If it keeps happening, reload the page.',
    },
    {
      name: 'lab-no-saved-reply',
      state: { state: 'lab-no-saved-reply' },
      title: 'No saved reply for this request.',
      body: 'The Lab only replays replies saved from the live site.',
    },
  ]

  it.each(plain)('$name gives its title in the live region and one body paragraph, with no buttons or list', (c) => {
    const html = card(c.state)
    expect(liveRegion(html)).toContain(`>${esc(c.title)}</h2>`)
    expect(bodyParagraphs(html)).toEqual([esc(c.body)])
    expect(html).not.toContain('<button')
    expect(html).not.toContain('<ul')
  })

  it('shows the saved St. Louis reply as one choice button and the fix button, with no body paragraph', () => {
    const raw = readLiveByName('stlouis-cityhall').body as { choices: string[] }
    expect(raw.choices).toHaveLength(1)
    const html = card(savedState('stlouis-cityhall'))
    expect(liveRegion(html)).toContain('>Is this your address?</h2>')
    expect(buttonsOf(html, 'choice')).toEqual([esc(raw.choices[0] ?? '')])
    expect(buttonsOf(html, 'text-button')).toEqual(['No, let me fix it'])
    expect(html).not.toContain('state-body')
    expect(html).not.toContain('<ul')
  })

  it('shows both choices of the saved Philadelphia reply and None of these, with no cut-short line', () => {
    const raw = readLiveByName('more-than-one-philadelphia-carpenter').body as { choices: string[] }
    expect(raw.choices).toHaveLength(2)
    const html = card(savedState('more-than-one-philadelphia-carpenter'))
    expect(liveRegion(html)).toContain('>Which one is your home?</h2>')
    expect(html).toContain('<ul class="choices m-0 p-0 list-none" role="list">')
    expect(buttonsOf(html, 'choice')).toEqual(raw.choices.map(esc))
    expect(html.match(/<li>/g)).toHaveLength(2)
    expect(buttonsOf(html, 'text-button')).toEqual(['None of these'])
    expect(html).not.toContain('state-body')
    expect(html).not.toContain('cut short')
  })

  it('adds the cut-short line between the choices and None of these when the choices were cut', () => {
    const raw = readLiveByName('more-than-one-philadelphia-carpenter').body as { choices: string[] }
    const html = card({ state: 'more-than-one-address', choices: raw.choices, choicesCut: true })
    expect(bodyParagraphs(html)).toEqual(['The list was cut short. If your home is not here, add your ZIP code and try again.'])
    expect(html.indexOf('</ul>')).toBeLessThan(html.indexOf('state-body'))
    expect(html.indexOf('state-body')).toBeLessThan(html.indexOf('None of these'))
  })

  it('lists the water systems of a not-covered reply with the label, the name and the EPA ID', () => {
    const html = card({ state: 'not-covered', waterSystems: [{ id: 'MI0001800', name: 'XK WATER' }] })
    expect(liveRegion(html)).toContain('>Aavi does not read a record for this address yet.</h2>')
    expect(bodyParagraphs(html)).toEqual([EVERY_SYSTEM])
    expect(html).toContain('<p class="t-note text-ink-3 mt-4 mb-0">Water systems that may serve this address:</p>')
    expect(html).toContain('<ul class="state-list m-0 p-0 list-none" role="list">')
    expect(html).toContain('<span class="t-body text-ink">XK WATER</span>')
    expect(html).toContain('<span class="epa-id t-record">EPA ID MI0001800</span>')
  })

  it('names how many utilities Aavi reads once the cities list has loaded', () => {
    const html = card({ state: 'not-covered' }, { citiesCount: 14 })
    expect(bodyParagraphs(html)).toEqual([`Aavi reads the public records of 14 water utilities so far. ${EVERY_SYSTEM}`])
  })

  it('draws no water-systems label or list when the reply names none', () => {
    for (const state of [{ state: 'not-covered' }, { state: 'not-covered', waterSystems: [] }] as NonAnswer[]) {
      const html = card(state)
      expect(html).not.toContain('Water systems that may serve')
      expect(html).not.toContain('<ul')
    }
  })

  it('links the utility that has a page and shows the other by name only', () => {
    const html = card({
      state: 'could-not-confirm-utility',
      utilities: [
        { name: 'Example Water Department', publisherPage: 'https://example.org/lead-pipes' },
        { name: 'Plain Water Authority', publisherPage: '' },
      ],
    })
    expect(liveRegion(html)).toContain('>More than one utility could serve this address.</h2>')
    expect(bodyParagraphs(html)).toEqual([esc("Aavi will not guess which record is yours. Each utility's own page:")])
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain(
      '<a class="link-draw t-body" href="https://example.org/lead-pipes" target="_blank" rel="noopener noreferrer">' +
        'Example Water Department <span class="arrow" aria-hidden="true">↗</span>' +
        '<span class="sr-only"> (opens in a new tab)</span></a>',
    )
    expect(html).toContain('<span class="t-body text-ink">Plain Water Authority</span>')
    expect(html.match(/<li/g)).toHaveLength(2)
  })

  it('starts below its place and rises, unless the page asks for reduced motion', () => {
    const state = savedState('notfound-detroit')
    expect(card(state)).toContain('translateY(12px)')
    const reduced = cardReduced(state)
    expect(reduced).not.toContain('translateY')
    expect(reduced).toContain('opacity:0')
  })
})

describe('AnswerPanel', () => {
  const akron = readLiveByName('split-akron-cityhall').body as AnswerBody
  const detroit = readLiveByName('lead-detroit-store').body as AnswerBody
  const dc = readLiveByName('nonlead-dc-wilson').body as AnswerBody
  const galvanized = readLiveByName('galvanized-detroit-alumni-house').body as AnswerBody

  function sourceLink(body: AnswerBody): string {
    return (
      `<a class="link-draw" href="${esc(body.sourceUrl)}" target="_blank" rel="noopener noreferrer">` +
      `${esc(body.sourceName)} <span class="arrow" aria-hidden="true">↗</span>` +
      '<span class="sr-only"> (opens in a new tab)</span></a>'
    )
  }

  it('gives the Akron answer its class word as a focusable heading, with the matched address and the overline', () => {
    const html = panel(akron)
    expect(html).toContain('aria-labelledby="class-word"')
    expect(html).toMatch(/<h2[^>]*id="class-word"[^>]*>UNKNOWN<\/h2>/)
    expect(html).toMatch(/<h2[^>]*tabindex="-1"[^>]*>/)
    expect(html).toMatch(/<h2[^>]*data-letters="7"[^>]*>/)
    expect(html).toMatch(/<h2[^>]*class="class-word t-display-class c-unknown m-0"[^>]*>/)
    expect(html).toContain(`<p class="answer-overline t-label m-0">${esc("YOUR UTILITY'S RECORD FOR")}</p>`)
    expect(html).toContain(`<p class="answer-address t-record m-0">${esc(akron.matchedAddress)}</p>`)
  })

  it('gives the Akron answer its statement, meaning, records line, notice and button', () => {
    const html = panel(akron)
    expect(html).toContain(
      `<p class="answer-statement t-lead-in m-0">${esc("The utility's record does not say what this line is made of. This is the most common answer.")}</p>`,
    )
    expect(html).toContain(
      '<p class="answer-meaning t-body m-0">Unknown means nobody has recorded what the pipe is made of. It could be lead. You can often find out yourself at the water meter.</p>',
    )
    expect(html).toContain(
      '<p class="answer-records t-body m-0">The utility lists 2 records at this address. Aavi shows the most serious one.</p>',
    )
    expect(html).toContain(`<span>${esc("This is the water utility's own record, not a water test.")}</span>`)
    expect(html).toContain('<button type="button" class="btn-secondary">Look up another address</button>')
  })

  it('puts the utility side, the valve mark and the home side in that order, each in its own class colour', () => {
    const html = panel(akron)
    const utility = html.indexOf('UTILITY SIDE')
    const mark = html.indexOf('<span class="sides-mark" aria-hidden="true">')
    const home = html.indexOf('HOME SIDE')
    expect(utility).toBeGreaterThan(-1)
    expect(mark).toBeGreaterThan(utility)
    expect(home).toBeGreaterThan(mark)
    expect(html.slice(mark, home)).toContain(`d="${MOTIF_PATH}"`)
    expect(html).toContain('<p class="side-word c-nonlead m-0">NON-LEAD</p>')
    expect(html).toContain('<p class="side-word c-unknown m-0">UNKNOWN</p>')
    expect(html).toContain('<h3 class="sides-title t-label m-0">BOTH SIDES OF THE LINE</h3>')
  })

  it('gives each Akron side its saved part with the raw value in quotes, its chip and its note', () => {
    const html = panel(akron)
    expect(html).toContain('<p class="part-field t-record m-0">Material_S</p>')
    expect(html).toContain(`<span>${esc('"OT"')}</span><span class="class-chip t-label c-nonlead">NON-LEAD</span>`)
    expect(html).toContain('<p class="part-field t-record m-0">Material_HL</p>')
    expect(html).toContain(`<span>${esc('"MU"')}</span><span class="class-chip t-label c-unknown">UNKNOWN</span>`)
    expect(html).toContain('<p class="part-note t-note m-0">Official class</p>')
    expect(html).not.toContain('WHOLE LINE')
  })

  it('links the Akron source to the saved address and gives the record date with its basis', () => {
    const html = panel(akron)
    expect(html).toContain(`<dt class="fact-label t-label">SOURCE</dt><dd class="fact-value m-0">${sourceLink(akron)}</dd>`)
    expect(html).toContain(
      '<dt class="fact-label t-label">RECORD DATE</dt><dd class="fact-value m-0">Oct 16, 2024, when the utility last edited its map layer</dd>',
    )
  })

  it('gives the Detroit store lead, the whole-line card first, and both sides as not classified', () => {
    const html = panel(detroit)
    expect(html).toMatch(/<h2[^>]*id="class-word"[^>]*>LEAD<\/h2>/)
    expect(html).toMatch(/<h2[^>]*class="class-word t-display-class c-lead m-0"[^>]*>/)
    expect(html).toContain(`<p class="answer-statement t-lead-in m-0">${esc("The utility's record says lead.")}</p>`)
    expect(html).toContain('<p class="card-label t-label m-0">WHOLE LINE</p>')
    expect(html.indexOf('WHOLE LINE')).toBeLessThan(html.indexOf('BOTH SIDES OF THE LINE'))
    expect(html).toContain('<p class="part-field t-record m-0">FEDERALCLASSIFICATION</p>')
    expect(html).toContain(`<span>${esc('"Lead"')}</span><span class="class-chip t-label c-lead">LEAD</span>`)
    expect(html.match(/<p class="side-word is-empty m-0">NOT CLASSIFIED<\/p>/g)).toHaveLength(2)
    expect(
      html.match(
        /<p class="side-note t-note m-0">The utility does not classify this side on its own\. The whole-line class applies\.<\/p>/g,
      ),
    ).toHaveLength(2)
    expect(html).toContain(`<p class="part-note t-note m-0">${RAISE_ONLY_NOTE}</p>`)
    expect(html).not.toContain('answer-records')
  })

  it('links the Detroit source and says the utility publishes no date', () => {
    const html = panel(detroit)
    expect(html).toContain(sourceLink(detroit))
    expect(html).toContain(
      '<dt class="fact-label t-label">RECORD DATE</dt><dd class="fact-value m-0">The utility publishes no date for this record.</dd>',
    )
  })

  it('gives the DC building non-lead, the blank value as blank in the record, and the no-date statement', () => {
    const html = panel(dc)
    expect(html).toMatch(/<h2[^>]*id="class-word"[^>]*>NON-LEAD<\/h2>/)
    expect(html).toContain(
      `<p class="answer-statement t-lead-in m-0">${esc("The utility's record says non-lead. The utility publishes no date for this record.")}</p>`,
    )
    expect(html).toContain('<p class="answer-meaning t-body m-0">Old faucets and solder inside a home can still add lead.</p>')
    expect(html).toContain('<p class="part-field t-record m-0">POEServiceMaterialType</p>')
    expect(html).toContain('<span>(blank in the record)</span><span class="class-chip t-label c-unknown">UNKNOWN</span>')
    expect(html).toContain(sourceLink(dc))
  })

  it('gives the galvanized building its second line after the first, with the rust colour class', () => {
    const html = panel(galvanized)
    expect(html).toMatch(
      /<h2[^>]*id="class-word"[^>]*>GALVANIZED <span class="class-word-second t-label">REQUIRING REPLACEMENT<\/span><\/h2>/,
    )
    expect(html).toMatch(/<h2[^>]*class="class-word t-display-class c-grr m-0"[^>]*>/)
    expect(html).toMatch(/<h2[^>]*data-letters="10"[^>]*>/)
    expect(html).toContain(
      `<p class="answer-statement t-lead-in m-0">${esc("The utility's record says galvanized, requiring replacement.")}</p>`,
    )
    expect(html).toContain('<span class="class-chip t-label c-grr">GALVANIZED REQUIRING REPLACEMENT</span>')
  })

  it('keeps a space before a side card second line, so a screen reader reads two words', () => {
    const side = { class: 'galvanized-requiring-replacement' as const, parts: [] }
    const html = panel({ ...galvanized, utilitySide: side, homeSide: side })
    expect(html).toContain('GALVANIZED <span class="side-word-second t-label">REQUIRING REPLACEMENT</span>')
    expect(html).not.toContain('GALVANIZED<span class="side-word-second')
  })

  it('draws a reply text as text, never as markup', () => {
    const html = panel({ ...akron, matchedAddress: '<img onerror=x>' })
    expect(html).toContain('&lt;img onerror=x&gt;')
    expect(html).not.toContain('<img')
  })
})

describe('the words on both panels', () => {
  const BANNED = [/\bsafe\b/i, /no lead/i, /lead-free/i, /\bclean\b/i, /seamless/i, /robust/i, /leverage/i, /unlock/i, /empower/i]
  const LONG_DASH = String.fromCharCode(8212)

  const replies = readLiveLookups().map((f) => [f.name, f.body] as const)

  it.each(replies)('%s renders with none of the banned words', (_name, body) => {
    const html = stateOf(body) === 'answer' ? panel(body as AnswerBody) : card(body as NonAnswer)
    const text = visibleText(html)
    for (const word of BANNED) expect(text, String(word)).not.toMatch(word)
    expect(text.includes(LONG_DASH)).toBe(false)
  })
})
