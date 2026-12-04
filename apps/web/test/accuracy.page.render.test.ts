// Does not cover: a draw, the rules running, or a hostile address being sent (those need a browser and the
// live site), the CSS, or the stacked table under 720px. It renders to static markup with every fetch left
// pending, so it checks the words, the links and the attributes of the first paint, plus the small pure
// helpers the page uses. Every expected line of copy is typed here from the design spec.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AccuracyPage } from '../src/site/accuracy/AccuracyPage'
import { AccuracyRun, secondsText, sumRun } from '../src/site/accuracy/AccuracyRun'
import { BreakIt, RULE_LIST, hostileVerdict, shownAddress } from '../src/site/accuracy/BreakIt'
import { RULES } from '../src/site/accuracy/breakItRules'
import { parseCityList } from '../src/site/accuracy/checkReply'
import { HOSTILE } from '../src/site/accuracy/hostileInputs'
import { SampleDraw } from '../src/site/accuracy/SampleDraw'
import runData from '../src/site/accuracy/accuracyRun.json'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const GITHUB = 'https://github.com/ramakrishnanhulk20/aavi'
const LONG_DASH = String.fromCharCode(0x2014)

const pageHtml = renderToStaticMarkup(createElement(AccuracyPage))

const cityFixture = JSON.parse(readFileSync(join(webRoot, 'test', 'fixtures', 'live', 'cities.json'), 'utf8')) as { body: unknown }
const cityList = parseCityList(cityFixture.body)
if (cityList === null) throw new Error('the saved cities reply did not parse')

function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

function attr(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)
  return found === null ? null : (found[1] ?? null)
}

function anchorsIn(markup: string): { open: string; inner: string }[] {
  return [...markup.matchAll(/<a(?=[\s>])([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({ open: `<a${m[1] ?? ''}>`, inner: m[2] ?? '' }))
}

function tagsIn(markup: string, name: string): string[] {
  return markup.match(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g')) ?? []
}

describe('the accuracy page, first paint', () => {
  it('has the eyebrow, the title and the lead', () => {
    expect(pageHtml).toContain('Check our work')
    expect(pageHtml).toMatch(/<h1 class="ap-page-title">Every answer, next to the city(&#x27;|')s own record<\/h1>/)
    expect(pageHtml).toContain(
      escaped(
        "Aavi never writes its own verdict. It reads the utility's record and maps it to EPA's four classes. Watch it do that on records drawn at random, right now, and see how the last full test went.",
      ),
    )
  })

  it('shows the current page in the header', () => {
    const current = tagsIn(pageHtml, 'a').filter((tag) => attr(tag, 'aria-current') === 'page')
    expect(current.map((tag) => attr(tag, 'href'))).toEqual(['/accuracy'])
  })

  it('has the three section titles', () => {
    expect(pageHtml).toContain('>Draw five records, live</h2>')
    expect(pageHtml).toContain(`>The last full test: 878 answers, 0 wrong records</h2>`)
    expect(pageHtml).toContain('>Try to break it</h2>')
    expect(pageHtml).toContain('>What this page cannot show</h2>')
  })

  it('shows a loading picker and no draw button while the city list is pending', () => {
    expect(pageHtml).toContain('class="ap-skel"')
    expect(pageHtml).not.toContain('Draw five records</button>')
    expect(pageHtml).not.toContain('aria-pressed')
  })

  it('has the six hostile labels and one Send it button for each', () => {
    for (const item of HOSTILE) expect(pageHtml).toContain(escaped(item.label))
    expect(pageHtml.match(/>Send it<\/button>/g)).toHaveLength(6)
  })

  it('has the full-report link, opening in a new tab', () => {
    const report = anchorsIn(pageHtml).find((a) => attr(a.open, 'href') === `${GITHUB}/blob/main/docs/accuracy.md`)
    expect(report).toBeDefined()
    expect(attr(report?.open ?? '', 'target')).toBe('_blank')
    expect(attr(report?.open ?? '', 'rel')).toBe('noopener noreferrer')
    expect(textOf(report?.inner ?? '')).toContain('Full report on GitHub')
  })

  it('links to the meter check from the closing note', () => {
    const meter = anchorsIn(pageHtml).filter((a) => attr(a.open, 'href') === '/meter' && (attr(a.open, 'class') ?? '').includes('ap-cite'))
    expect(meter).toHaveLength(1)
    expect(textOf(meter[0]?.inner ?? '')).toBe('Check your pipe')
    expect(pageHtml).toContain(
      escaped('A record can be wrong at the source. Aavi shows what the utility wrote and cannot see the pipe in the ground. That is what the check at the meter is for.'),
    )
  })

  it('gives every external link rel noopener noreferrer', () => {
    const external = anchorsIn(pageHtml).filter((a) => /^https?:/.test(attr(a.open, 'href') ?? ''))
    expect(external.length).toBeGreaterThan(0)
    for (const a of external) expect(attr(a.open, 'rel')).toBe('noopener noreferrer')
  })

  it('writes no em-dash', () => {
    expect(pageHtml).not.toContain(LONG_DASH)
  })
})

describe('the draw section with the saved city list', () => {
  const html = renderToStaticMarkup(createElement(SampleDraw, { cities: { status: 'ok', value: cityList } }))
  const buttons = tagsIn(html, 'button')

  it('has one toggle button per city, the first one pressed', () => {
    const toggles = buttons.filter((tag) => attr(tag, 'aria-pressed') !== null)
    expect(toggles).toHaveLength(10)
    expect(toggles.map((tag) => attr(tag, 'aria-pressed'))).toEqual(['true', ...Array(9).fill('false')])
    for (const city of cityList) expect(html).toContain(`>${escaped(city.city ?? city.name)}</button>`)
  })

  it('labels a city with no city name by its utility name', () => {
    const nys = cityList.find((c) => c.key === 'nys')
    expect(nys?.city).toBeNull()
    expect(html).toContain(`>${escaped(nys?.name ?? '')}</button>`)
  })

  it('has the draw button, enabled, and no result or failure yet', () => {
    expect(html).toContain('>Draw five records</button>')
    const go = buttons.find((tag) => (attr(tag, 'class') ?? '').includes('ap-acc-go'))
    expect(go).not.toMatch(/\sdisabled/)
    expect(html).not.toContain('<table')
    expect(html).not.toContain('Asking ')
  })

  it('says the reply failed when the city list could not be read', () => {
    const failed = renderToStaticMarkup(createElement(SampleDraw, { cities: { status: 'failed' } }))
    expect(failed).toContain('No reply came back. Check your connection and try again.')
    expect(failed).not.toContain('aria-pressed')
  })
})

describe('the last full test', () => {
  const sums = sumRun(runData.cities)
  const html = renderToStaticMarkup(createElement(AccuracyRun, { cities: { status: 'ok', value: cityList } }))

  it('sums the cities to the totals in the saved run', () => {
    expect(sums).toEqual({ drawn: 994, answered: 878, sameRecord: 878, wrongRecord: 0, classMoreSevere: 9 })
  })

  it('writes the lead sentence with the run day, the rows per city and the number of feeds', () => {
    expect(html).toContain(
      'On Dec 3, 2026, Aavi drew 994 random records from the 10 feeds, up to 100 from each, looked each one up by its address the way a visitor would, and checked that the answer came back to the same record.',
    )
  })

  it('has the seven columns, one row per city and an All cities row', () => {
    const heads = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1])
    expect(heads).toEqual(['City', 'Drawn', 'Answered', 'Same record', 'Wrong record', 'Stricter class', 'Median time'])
    const body = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'))
    expect(body.match(/<tr>/g)).toHaveLength(10)
    expect(html).toContain('<td>All cities</td>')
  })

  it('names each city from the list, and shows the median in seconds', () => {
    expect(html).toContain('<td>Detroit</td>')
    expect(html).toContain('<td class="num">2.9 s</td>')
    expect(secondsText(2880)).toBe('2.9 s')
    expect(secondsText(2433)).toBe('2.4 s')
  })

  it('uses the key until the city list loads', () => {
    const waiting = renderToStaticMarkup(createElement(AccuracyRun, { cities: { status: 'loading' } }))
    expect(waiting).toContain('<td>detroit</td>')
    expect(waiting).toContain('<td>stlouis</td>')
  })

  it('marks a zero in wrong records ok, and any other count bad', () => {
    expect(html).toContain('<span class="ap-tag ap-tag--ok">0</span>')
    expect(html).not.toContain('ap-tag--bad')
  })

  it('has the two notes and the report link', () => {
    const text = textOf(html)
    expect(text).toContain('Not every draw is answered: when an address matches more than one record or cannot be confirmed, the lookup stops and asks rather than guess.')
    expect(text).toContain('Stricter class means the address holds more than one record, and the answer shows the most severe class among them.')
    expect(html).toContain(`href="${GITHUB}/blob/main/docs/accuracy.md"`)
  })
})

describe('try to break it', () => {
  it('lists the same rules, in the same order, as the code that runs them', () => {
    expect(RULE_LIST).toEqual(RULES.map((rule) => ({ id: rule.id, text: rule.text })))
  })

  it('starts with every rule marked Not run and the button enabled', () => {
    const html = renderToStaticMarkup(createElement(BreakIt))
    expect(html.match(/>Not run</g)).toHaveLength(3)
    expect(html).toContain('>Run 3,000 random cases</button>')
    expect(html).toContain('Two attacks you can run from this page. Both run against the real code.')
    expect(html).toContain('>Hostile addresses</h3>')
  })

  // The failure line shows only after the rules chunk fails to load. That needs a click and a failing import, which
  // static markup cannot do, so this checks only that the first paint does not carry it.
  it('does not show the load-failure line before anything has run', () => {
    const html = renderToStaticMarkup(createElement(BreakIt))
    expect(html).not.toContain('The test code did not load')
  })

  it('shows an address cut to 48 characters with an ellipsis, and a control character as its code', () => {
    expect(shownAddress('A'.repeat(2000))).toBe(`${'A'.repeat(48)}…`)
    expect(shownAddress('../../../etc/passwd')).toBe('../../../etc/passwd')
    expect(shownAddress('100 Main St\u0000 Detroit MI')).toBe('100 Main St\\u0000 Detroit MI')
    expect(shownAddress('A'.repeat(48))).toBe('A'.repeat(48))
  })

  it('reads a reply as a pass unless the lookup answered with a record', () => {
    expect(hostileVerdict({ state: 'refused', reason: 'bad-body', retryAfterSeconds: null })).toEqual({ tone: 'ok', text: 'Refused: bad-body' })
    expect(hostileVerdict({ state: 'address-not-found' })).toEqual({ tone: 'ok', text: 'No record: address-not-found' })
    expect(hostileVerdict({ state: 'not-covered' })).toEqual({ tone: 'ok', text: 'No record: not-covered' })
    expect(hostileVerdict({ state: 'offline' })).toEqual({ tone: 'quiet', text: 'No reply: check your connection and send it again' })
    expect(hostileVerdict({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 })).toEqual({
      tone: 'quiet',
      text: 'Not tested: too many lookups, try again in a minute',
    })
    expect(hostileVerdict({ state: 'unreadable' })).toEqual({ tone: 'quiet', text: 'No reply: check your connection and send it again' })
  })

  it('reads an answer as a failure', () => {
    const answer = {
      state: 'answer' as const,
      matchedAddress: '1 MAIN ST',
      class: 'unknown' as const,
      wholeLine: 'not-published' as const,
      utilitySide: 'not-published' as const,
      homeSide: 'not-published' as const,
      recordCount: 1,
      sourceName: 'Detroit',
      sourceUrl: 'https://detroitmi.gov/LSLR',
      source: 'detroit',
      asOf: 'date not published' as const,
    }
    expect(hostileVerdict(answer)).toEqual({ tone: 'bad', text: 'Answered with a record' })
  })
})
