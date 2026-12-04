// Does not cover: the click on "Check your pipe" (it needs a browser), the reveal animation, or how the panel
// looks. It renders to static markup, so it checks the words, the links and their attributes. The two answers are
// saved live replies; only the three cases that need a source the fixtures lack are built by changing one field.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AnswerBody, CitiesBody } from '../src/client/types'
import { EPA_STEPS } from '../src/site/guide/epaSteps'
import { readHandoff } from '../src/site/guide/handoff'
import { UTILITY_GUIDES } from '../src/site/guide/utilities'
import { TonightPanel, checkPipeHandoff, handoffFor } from '../src/site/TonightPanel'
import { readLiveByName, readLiveLookups } from './helpers/liveFixtures'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }))

const cities = { status: 'ok', value: { cities: [] } as CitiesBody } as const

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function render(answer: AnswerBody | null): string {
  return renderToStaticMarkup(createElement(TonightPanel, { answer, cities }))
}

function answerOf(name: string): AnswerBody {
  return readLiveByName(name).body as AnswerBody
}

function openTags(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : (found[1] ?? null)
}

const lead = answerOf('lead-detroit-store')
const unknown = answerOf('unknown-detroit-library')
const detroit = UTILITY_GUIDES.detroit

describe('the tonight panel after a Detroit lead answer', () => {
  const html = render(lead)

  it('is a labelled section with its eyebrow, title and lead-in', () => {
    expect(html).toContain('<section class="ap-tonight ap-wrap" aria-labelledby="tonight-title">')
    expect(html).toContain('Tonight')
    expect(html).toContain('<h2 id="tonight-title" class="ap-h2 ap-tonight-title">What you can do tonight</h2>')
    expect(html).toContain('These steps lower lead from any pipe. They come from EPA.')
  })

  it('lists the seven EPA steps in order with the quote on each link', () => {
    expect(html.match(/class="ap-tonight-step"/g)).toHaveLength(7)
    let from = 0
    for (const step of EPA_STEPS) {
      const at = html.indexOf(escaped(step.text), from)
      expect(at, step.id).toBeGreaterThan(from - 1)
      from = at
    }
    const links = openTags(html, 'a').filter((tag) => (attr(tag, 'title') ?? '') !== '')
    expect(links.map((tag) => attr(tag, 'title'))).toEqual(EPA_STEPS.map((step) => escaped(step.quote)))
    expect(links.map((tag) => attr(tag, 'href'))).toEqual(EPA_STEPS.map((step) => step.url))
  })

  it('shows the utility block with its four labels and a tag each', () => {
    expect(html).toContain('From your utility')
    expect(html).toContain(escaped(detroit?.utility ?? ''))
    for (const label of ['Free water test', 'Filters', 'Pipe replacement', 'Tell them what your pipe is']) {
      expect(html, label).toContain(`>${label}</p>`)
    }
    expect(html.match(/class="ap-tag ap-tag--ok">Offered</g)).toHaveLength(4)
    expect(html).toContain(
      escaped("Checked on Dec 3, 2026, from the utility's own pages. Programs change: confirm with the utility."),
    )
  })

  it('quotes the Detroit department word for word, with the page it came from', () => {
    for (const block of [detroit?.testKit, detroit?.filters, detroit?.replacement, detroit?.selfReport]) {
      expect(html).toContain(escaped(`"${block?.quote ?? ''}"`))
    }
    expect(html).toContain('>detroitmi.gov<')
    expect(html).toContain('>app.smartsheet.com<')
  })

  it('gives the phone as printed and a call link with digits only', () => {
    expect(html).toContain('href="tel:3132678000"')
    expect(html).toContain('>(313) 267-8000</a>')
  })

  it('ends the utility block with the lead page button in a new tab', () => {
    const button = openTags(html, 'a').find((tag) => (attr(tag, 'class') ?? '').includes('ap-tonight-lead-page'))
    expect(attr(button ?? '', 'href')).toBe('https://detroitmi.gov/LSLR')
    expect(attr(button ?? '', 'target')).toBe('_blank')
    expect(html).toContain(escaped("Open Detroit Water and Sewerage Department (DWSD), City of Detroit's lead page"))
  })

  it('offers the meter check with the words for a class that is not unknown', () => {
    expect(html).toContain('Want to see the pipe for yourself?')
    expect(html).not.toContain('Your record says unknown.')
    expect(html).toContain(
      escaped(
        "EPA's coin and magnet check at the water meter, one question at a time. You get a one-page report to send to your utility.",
      ),
    )
    expect(html).toContain('>Check your pipe</button>')
  })

  it('opens every outside link in a new tab, safely, with the hidden words for readers', () => {
    const outside = openTags(html, 'a').filter((tag) => (attr(tag, 'href') ?? '').startsWith('https://'))
    expect(outside.length).toBeGreaterThan(7)
    for (const tag of outside) {
      expect(attr(tag, 'target'), tag).toBe('_blank')
      expect(attr(tag, 'rel'), tag).toBe('noopener noreferrer')
    }
    expect(html.match(/ \(opens in a new tab\)/g)?.length).toBe(outside.length)
  })

  it('holds no em-dash', () => {
    expect(html).not.toContain(String.fromCharCode(0x2014))
  })
})

describe('the meter call to action', () => {
  it('asks the visitor to find out when the record says unknown', () => {
    const html = render(unknown)
    expect(html).toContain('Your record says unknown. Find out yourself in two minutes.')
    expect(html).not.toContain('Want to see the pipe for yourself?')
  })

  it('names the meter when there is no answer', () => {
    expect(render(null)).toContain('Check the pipe at your meter in two minutes.')
  })
})

describe('the panel with no answer', () => {
  const html = render(null)

  it('shows the seven steps and the call to action, and no utility block', () => {
    expect(html).toContain('What you can do tonight')
    expect(html.match(/class="ap-tonight-step"/g)).toHaveLength(7)
    expect(html).not.toContain('From your utility')
    expect(html).not.toContain('ap-tonight-utility')
    expect(html).toContain('>Check your pipe</button>')
  })
})

describe('a utility that could not be read', () => {
  const html = render({ ...lead, source: 'akron', sourceName: 'City of Akron' })

  it('says so in place of the four rows and still offers the lead page', () => {
    expect(html).toContain(
      escaped(
        "We could not read City of Akron Water Supply Bureau (Service Department)'s pages when we checked on Dec 3, 2026: its site turned our reader away. Open its lead page in your browser, or call the utility.",
      ),
    )
    expect(html).not.toContain('Free water test')
    expect(html).not.toContain('ap-tonight-row')
    expect(html).toContain('https://www.akronohio.gov/departments/service/water_supply_bureau/lead_mitigation.php')
  })
})

describe('a utility with no guide yet', () => {
  const html = render({ ...lead, source: 'newcity', sourceName: 'Newcity Water', sourceUrl: 'https://newcity.example/lead' })

  it('shows only its name and a button to the page the answer came from', () => {
    expect(html).toContain('From your utility')
    expect(html).toContain('href="https://newcity.example/lead"')
    expect(html).toContain(escaped("Open Newcity Water's lead page"))
    expect(html).not.toContain('Free water test')
    expect(html).not.toContain('Checked on')
  })

  it('treats a source key that is a built-in object name as having no guide', () => {
    const odd = { ...lead, source: 'constructor', sourceName: 'Odd Water', sourceUrl: 'https://odd.example/lead' }
    expect(render(odd)).toContain(escaped("Open Odd Water's lead page"))
    checkPipeHandoff(odd, '2026-12-04T10:00:00.000Z')
    expect(readHandoff()?.utility).toBe('Odd Water')
  })
})

describe('the hand-off to the meter page', () => {
  it('keeps a full hand-off for every saved answer, to be read back by the meter page', () => {
    const answers = readLiveLookups()
      .map((reply) => reply.body as { state: string })
      .filter((body): body is AnswerBody => body.state === 'answer')
    expect(answers.length).toBeGreaterThan(3)
    for (const answer of answers) {
      const now = '2026-12-04T10:00:00.000Z'
      checkPipeHandoff(answer, now)
      const kept = readHandoff()
      expect(kept, answer.matchedAddress).toEqual(handoffFor(answer, UTILITY_GUIDES[answer.source], now))
      for (const field of ['matchedAddress', 'sourceKey', 'utility', 'recordWords', 'recordDate', 'lookedUpAt'] as const) {
        expect(kept?.[field], `${answer.matchedAddress} ${field}`).not.toBe('')
      }
      expect(kept?.sourceUrl.startsWith('https://'), answer.matchedAddress).toBe(true)
    }
  })

  it('carries the answer card words, the record date text and the guide name', () => {
    const handoff = handoffFor(lead, detroit, '2026-12-04T10:00:00.000Z')
    expect(handoff).toEqual({
      matchedAddress: '10062 YOSEMITE ST, DETROIT, MI, 48204',
      sourceKey: 'detroit',
      utility: 'Detroit Water and Sewerage Department (DWSD), City of Detroit',
      recordClass: 'lead',
      recordWords: 'LEAD',
      recordDate: 'The utility publishes no date for this record.',
      sourceUrl: 'https://detroitmi.gov/LSLR',
      lookedUpAt: '2026-12-04T10:00:00.000Z',
    })
  })

  it('joins both words of the galvanized class with a space', () => {
    const galvanized = answerOf('galvanized-detroit-alumni-house')
    expect(handoffFor(galvanized, detroit, 'x').recordWords).toBe('GALVANIZED REQUIRING REPLACEMENT')
  })

  it('names the utility from the answer when there is no guide', () => {
    expect(handoffFor(lead, undefined, 'x').utility).toBe('Detroit Water and Sewerage Department')
  })
})
