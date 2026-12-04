// Does not cover: clicks, focus, how the window looks, the drawing and entrance animations, or the container
// and mobile rules in window.css. It renders to static markup, so it checks the words, the order and the
// attributes of the first paint for the saved live replies and a few typed screens.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseLookupReply } from '../src/client/lookupReply'
import type { AnswerBody, Class, NonAnswer } from '../src/client/types'
import { WORD, buildAnswerView, type AnswerView } from '../src/ui/answerModel'
import { STATUS_LINE } from '../src/ui/homeState'
import { loadFixtures } from '../src/ui/loadFixtures'
import { IDLE_DIAGRAM_LABEL, diagramLabel, hasGalvanized, hasLead } from '../src/site/diagramModel'
import { RecordWindow } from '../src/site/RecordWindow'
import type { RecordWindowProps, WindowScreen } from '../src/site/windowTypes'
import { LIVE_DIR } from './helpers/liveFixtures'

const noop = () => {}

// Written out here, not imported, so the diagram colours are checked against the brief and not against the model.
const TOKEN_OF: Record<Class, string> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

// React writes text and attribute values with these five entities.
function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

function render(screen: WindowScreen, over: Partial<RecordWindowProps> = {}): string {
  const props: RecordWindowProps = {
    screen,
    reducedMotion: false,
    onChoose: noop,
    onFix: noop,
    onAnother: noop,
    headingRef: null,
    windowRef: null,
    ...over,
  }
  return renderToStaticMarkup(createElement(RecordWindow, props))
}

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, ' ')
}

interface SavedAnswer {
  name: string
  view: AnswerView
  body: AnswerBody
}

interface SavedNotice {
  name: string
  state: NonAnswer
}

const lookups = loadFixtures(LIVE_DIR).fixtures.filter((f) => f.request.path === '/api/lookup')

const answers: SavedAnswer[] = lookups.flatMap((f) => {
  const reply = parseLookupReply(f.status, f.retryAfter ?? null, f.body)
  return reply.state === 'answer' ? [{ name: f.name, body: reply, view: buildAnswerView(reply) }] : []
})

const notices: SavedNotice[] = lookups.flatMap((f) => {
  const reply = parseLookupReply(f.status, f.retryAfter ?? null, f.body)
  return reply.state === 'answer' ? [] : [{ name: f.name, state: reply }]
})

function answerScreen(a: SavedAnswer): WindowScreen {
  return { kind: 'answer', view: a.view, requestId: 1 }
}

function noticeNamed(name: string): SavedNotice {
  const found = notices.find((n) => n.name === name)
  if (found === undefined) throw new Error(`no saved notice named ${name}`)
  return found
}

describe('the record window, idle', () => {
  const html = render({ kind: 'idle' })

  it('is one labelled section with the waiting pill, the caption and the idle diagram label', () => {
    expect(html).toContain('id="record"')
    expect(html).toContain('aria-label="Service line record"')
    expect(html).toContain('Waiting for an address')
    expect(html).toContain('Look up an address and the record for each side of this pipe shows here.')
    expect(html).toContain(`aria-label="${esc(IDLE_DIAGRAM_LABEL)}"`)
    expect(html).toMatch(/<div[^>]*aria-live="polite"[^>]*>Look up an address and the record/)
  })

  it('shows no answer card and no class word', () => {
    expect(html).not.toContain('class-word')
    expect(html).not.toContain('state-title')
  })

  it('draws the pulse on the pipe, and draws none for a visitor who asks for reduced motion', () => {
    expect(html).toContain('animateMotion')
    expect(render({ kind: 'idle' }, { reducedMotion: true })).not.toContain('animateMotion')
  })
})

describe('the record window, busy', () => {
  it('says the record is being read, with the long status line only once it is asked for', () => {
    const quiet = render({ kind: 'busy', showStatus: false })
    expect(quiet).toContain('Reading the record')
    expect(quiet).not.toContain(esc(STATUS_LINE))
    const long = render({ kind: 'busy', showStatus: true })
    expect(long).toContain('Reading the record')
    expect(long).toContain(esc(STATUS_LINE))
  })

  it('keeps the pulse moving unless reduced motion is asked for', () => {
    expect(render({ kind: 'busy', showStatus: false })).toContain('animateMotion')
    expect(render({ kind: 'busy', showStatus: false }, { reducedMotion: true })).not.toContain('animateMotion')
  })
})

describe('the record window, answers', () => {
  it('has saved answers to check', () => {
    expect(answers.length).toBeGreaterThan(0)
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s shows its class word, source link, date and both sides', (_name, a) => {
    const html = render(answerScreen(a))
    expect(html).toMatch(new RegExp(`<h2[^>]*id="class-word"[^>]*>${a.view.classWord.primary}`))
    const link = new RegExp(`<a [^>]*href="${esc(a.view.source.href).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`).exec(html)
    expect(link?.[0]).toBeDefined()
    expect(link?.[0]).toContain('target="_blank"')
    expect(link?.[0]).toContain('rel="noopener noreferrer"')
    expect(html).toContain(esc(a.view.recordDateText))
    expect(html).toContain(a.view.sides[0].classWord)
    expect(html).toContain(a.view.sides[1].classWord)
    expect(html).toContain(esc("From the utility's record"))
    expect(html).toContain(`aria-label="${esc(diagramLabel(a.view))}"`)
    expect(html).not.toContain(esc(IDLE_DIAGRAM_LABEL))
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s labels each painted segment with its own class word and colour', (_name, a) => {
    const html = render(answerScreen(a))
    const svg = /<svg class="ap-diagram"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? ''
    const row = /<div class="ap-diagram-words"[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
    expect(svg).not.toBe('')
    expect(row).not.toBe('')
    const utility = { word: WORD[a.view.segments.utility].primary, token: TOKEN_OF[a.view.segments.utility] }
    const home = { word: WORD[a.view.segments.home].primary, token: TOKEN_OF[a.view.segments.home] }
    const word = (side: 'utility' | 'home', s: { word: string; token: string }) =>
      new RegExp(`<text class="ap-svg-word ap-svg-word--${side}"[^>]*style="fill:var\\(--ap-${s.token}\\)"[^>]*>${s.word}</text>`)
    expect(svg).toMatch(word('utility', utility))
    expect(svg).toMatch(word('home', home))
    expect(row).toContain(`<span style="color:var(--ap-${utility.token})">${utility.word}</span>`)
    expect(row).toContain(`<span style="color:var(--ap-${home.token})">${home.word}</span>`)
    expect(row.indexOf(utility.word)).toBeLessThan(row.lastIndexOf(home.word))
    expect(svg).not.toContain('NOT CLASSIFIED')
    expect(row).not.toContain('NOT CLASSIFIED')
    expect(svg).not.toContain('ap-tone-')
  })

  it('names LEAD in red over the whole-line lead pipe, while the side cards below still read NOT CLASSIFIED', () => {
    const a = answers.find((x) => x.name === 'lead-detroit-store')
    if (a === undefined) throw new Error('no saved lead-detroit-store answer')
    const html = render(answerScreen(a))
    const svg = /<svg class="ap-diagram"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? ''
    expect(svg.match(/style="fill:var\(--ap-lead\)"[^>]*>LEAD<\/text>/g)).toHaveLength(2)
    expect(html.match(/ap-side-word">NOT CLASSIFIED/g)).toHaveLength(2)
  })

  it('names GALVANIZED in the rust token over the whole-line galvanized pipe', () => {
    const a = answers.find((x) => x.name === 'galvanized-detroit-alumni-house')
    if (a === undefined) throw new Error('no saved galvanized-detroit-alumni-house answer')
    const html = render(answerScreen(a))
    const svg = /<svg class="ap-diagram"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? ''
    expect(svg.match(/style="fill:var\(--ap-grr\)"[^>]*>GALVANIZED<\/text>/g)).toHaveLength(2)
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s draws the lead halo and the galvanized dots only where they belong', (_name, a) => {
    const lead = hasLead(a.view)
    const grr = hasGalvanized(a.view)
    const html = render(answerScreen(a))
    expect(html.match(/ap-halo ap-halo--/g)?.length ?? 0).toBe(Number(lead.utility) + Number(lead.home))
    expect(html.match(/class="ap-dust"/g)?.length ?? 0).toBe(7 * (Number(grr.utility) + Number(grr.home)))
    const reduced = render(answerScreen(a), { reducedMotion: true })
    expect(reduced).not.toContain('animateMotion')
    expect(reduced).not.toContain('ap-halo ap-halo--')
    expect(reduced).not.toContain('class="ap-dust"')
  })

  it('makes the heading a focus target and takes the button text from the answer model', () => {
    const a = answers[0]
    if (a === undefined) throw new Error('no saved answer')
    const html = render(answerScreen(a))
    expect(html).toMatch(/<h2[^>]*tabindex="-1"[^>]*>/)
    expect(html).toContain(`>${esc(a.view.buttonText)}</button>`)
    expect(html).not.toContain('animateMotion')
  })

  it('draws a reply text as text, never as markup', () => {
    const a = answers[0]
    if (a === undefined) throw new Error('no saved answer')
    const view = buildAnswerView({ ...a.body, matchedAddress: '<img onerror=x>' })
    const html = render({ kind: 'answer', view, requestId: 1 })
    expect(html).toContain('&lt;img onerror=x&gt;')
    expect(html).not.toContain('<img')
  })
})

describe('the record window, notices', () => {
  it('shows the confirm-address choice as one button, with the fix button and the dimmed diagram', () => {
    const { state } = noticeNamed('stlouis-cityhall')
    const html = render({ kind: 'notice', state, context: {}, requestId: 1 })
    expect(html).toContain('Is this your address?')
    expect(html.match(/<button[^>]*class="ap-choice"/g)).toHaveLength(1)
    expect(html).toContain('No, let me fix it')
    expect(html).toContain('No answer to show')
    expect(html).toContain(`aria-label="${esc(IDLE_DIAGRAM_LABEL)}"`)
    expect(html).not.toContain('animateMotion')
    expect(html).not.toContain('class-word')
  })

  it('shows one button per choice when more than one address fits', () => {
    const { state } = noticeNamed('more-than-one-philadelphia-carpenter')
    if (state.state !== 'more-than-one-address') throw new Error('saved reply is not a choice list')
    const html = render({ kind: 'notice', state, context: {}, requestId: 1 })
    expect(html).toContain('Which one is your home?')
    expect(html.match(/<button[^>]*class="ap-choice"/g)).toHaveLength(state.choices.length)
    expect(html).toContain('None of these')
  })

  it('names how many utilities Aavi reads once the cities list has loaded', () => {
    const html = render({ kind: 'notice', state: { state: 'not-covered' }, context: { citiesCount: 14 }, requestId: 1 })
    expect(html).toContain('Aavi reads the public records of 14 water utilities so far.')
  })

  it('links the utility that has a page and shows the other by name only', () => {
    const html = render({
      kind: 'notice',
      state: {
        state: 'could-not-confirm-utility',
        utilities: [
          { name: 'Example Water Department', publisherPage: 'https://example.org/lead-pipes' },
          { name: 'Plain Water Authority', publisherPage: '' },
        ],
      },
      context: {},
      requestId: 1,
    })
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('href="https://example.org/lead-pipes" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('Plain Water Authority')
  })
})

describe('the words in the record window', () => {
  const BANNED = [/\bsafe\b/i, /no lead/i, /lead-free/i, /\bclean\b/i, /seamless/i, /robust/i, /leverage/i, /unlock/i, /empower/i]
  const LONG_DASH = String.fromCharCode(8212)

  const screens: (readonly [string, WindowScreen])[] = [
    ...answers.map((a) => [a.name, answerScreen(a)] as const),
    ...notices.map((n) => [n.name, { kind: 'notice', state: n.state, context: {}, requestId: 1 } as WindowScreen] as const),
    ['idle', { kind: 'idle' }],
    ['busy', { kind: 'busy', showStatus: true }],
  ]

  it.each(screens)('%s renders with none of the banned words', (_name, screen) => {
    const text = visibleText(render(screen))
    for (const word of BANNED) expect(text, String(word)).not.toMatch(word)
    expect(text.includes(LONG_DASH)).toBe(false)
  })
})
