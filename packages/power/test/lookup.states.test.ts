// Covers how mapLookup, renderLookup and runLookup treat each lookup state, with
// fixed examples. It does not cover generated bodies (lookup.property.test.ts),
// hostile free text (lookup.quoted.test.ts), the MCP server, or the live API.
// Fixtures: every state the live API returned is read from test/fixtures. The
// rest are the recorded replies with one field changed, or one-key bodies.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOOKUP_RESPONSE_CAP } from '../src/http.js'
import { mapLookup, renderLookup, runLookup, type LookupResult } from '../src/lookup.js'
import { QUOTED_LABEL } from '../src/text.js'
import {
  CLASS_STATEMENT,
  CLASS_WORDS,
  CONFIRM_NEXT,
  CUT_NEXT,
  LOOKUP_STATES,
  NOT_CLASSIFIED,
  NOT_PUBLISHED,
  NOTICE,
  NO_USABLE_DATE,
  PICK_NEXT,
  SERVICE,
  SERVICE_STATE,
  SOURCE_CHANGED,
  STATE_STATEMENT,
} from '../src/wording.js'
import { createFakeFetch, jsonResponse, respond } from './support/fakeFetch.js'

type Json = Record<string, any>

function fixture(name: string): Json {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Json
}

const answer = () => fixture('lookup.answer.json')
const many = () => fixture('lookup.more-than-one-address.json')
const noMatch = () => fixture('lookup.no-exact-match.json')
const detroitCities = () => fixture('cities.detroit.json')
const allCities = () => fixture('cities.all.json')

const map = (value: unknown): LookupResult => mapLookup({ kind: 'json', value })

function keysDeep(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysDeep(v, out))
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.add(k)
      keysDeep(v, out)
    }
  }
  return out
}

function expectNonAnswer(result: LookupResult) {
  expect(keysDeep(result).has('class')).toBe(false)
  expect(result.notice).toBe(NOTICE)
}

describe('recorded replies', () => {
  it('maps the recorded unknown answer', () => {
    const r = map(answer())
    expect(r.state).toBe('answer')
    expect(r.class).toBe('unknown')
    expect(r.statement).toBe(CLASS_STATEMENT.unknown)
    expect(r.matchedAddress).toEqual({ label: QUOTED_LABEL, text: '2 WOODWARD AVE, DETROIT, MI, 48226' })
    expect(r.sourceName?.text).toBe('Detroit Water and Sewerage Department')
    expect(r.sourceKey?.text).toBe('detroit')
    expect(r.sourceLink).toBe('https://detroitmi.gov/LSLR')
    expect(r.recordCount).toBe(3)
    expect(r.asOf).toEqual({ note: 'date not published' })
    expect(r.wholeLine).toMatchObject({ role: 'official', class: 'unknown' })
    expect(r.wholeLine).toMatchObject({ field: { text: 'FEDERALCLASSIFICATION' }, raw: { text: 'Lead Status Unknown' } })
  })

  it('maps the recorded more-than-one-address reply with both choices', () => {
    const r = map(many())
    expect(r.state).toBe('more-than-one-address')
    expect(r.choices?.map((c) => c.text)).toEqual(many().choices)
    expect(r.choicesCut).toBe(false)
    expect(r.nextStep).toBe(PICK_NEXT)
    expect(r.statement).toBe(PICK_NEXT)
    expectNonAnswer(r)
  })

  it('maps the recorded no-exact-match reply', () => {
    const r = map(noMatch())
    expect(r.state).toBe('no-exact-match')
    expect(r.statement).toBe(STATE_STATEMENT['no-exact-match'])
    expectNonAnswer(r)
  })
})

describe('confirm states', () => {
  it('confirm-address returns the one choice and the fixed next step', () => {
    const choice = many().choices[0] as string
    const r = map({ state: 'confirm-address', choices: [choice] })
    expect(r.state).toBe('confirm-address')
    expect(r.choices).toEqual([{ label: QUOTED_LABEL, text: choice }])
    expect(r.nextStep).toBe(CONFIRM_NEXT)
    expect(r.statement).toBe(CONFIRM_NEXT)
    expectNonAnswer(r)
  })

  it('confirm-address with two choices is the plain non-answer', () => {
    const r = map({ state: 'confirm-address', choices: many().choices })
    expect(r.state).toBe(SERVICE_STATE)
  })

  it('reports a cut list and tells the agent to ask for a fuller address', () => {
    const r = map({ ...many(), choicesCut: true })
    expect(r.choicesCut).toBe(true)
    expect(r.statement).toBe(CUT_NEXT)
    expect(r.nextStep).toBe(PICK_NEXT)
    expect(renderLookup(r)).toContain(CUT_NEXT)
  })

  it('keeps at most 10 choices and refuses a longer list', () => {
    const base = many().choices[0] as string
    const ten = Array.from({ length: 10 }, (_, i) => `${base} ${i}`)
    expect(map({ state: 'more-than-one-address', choices: ten }).choices).toHaveLength(10)
    const eleven = [...ten, `${base} 10`]
    expect(map({ state: 'more-than-one-address', choices: eleven }).state).toBe(SERVICE_STATE)
  })

  it('never fills confirm: runLookup sends one request with no confirm key', async () => {
    const fake = createFakeFetch([respond(() => jsonResponse(JSON.stringify(many())))])
    const reply = await runLookup(fake.fetch, { address: '260 Broadway, New York, NY' })
    expect(fake.calls).toHaveLength(1)
    expect(JSON.parse(fake.calls[0]!.body ?? '{}')).toEqual({ address: '260 Broadway, New York, NY' })
    expect(reply.structuredContent.state).toBe('more-than-one-address')
  })
})

describe('answer classes', () => {
  function withClass(c: string, asOf: unknown = { date: '2025-03-04', basis: 'record date' }): Json {
    const body = answer()
    body.class = c
    body.wholeLine.class = c
    body.asOf = asOf
    return body
  }

  it.each(CLASS_WORDS)('reports the class %s', (c) => {
    const r = map(withClass(c))
    expect(r.state).toBe('answer')
    expect(r.class).toBe(c)
    expect(renderLookup(r)).toContain(`Class: ${c}`)
  })

  it('words a non-lead answer as the utility record with its date', () => {
    const r = map(withClass('non-lead'))
    expect(r.statement).toContain("The utility's record says non-lead, as of 2025-03-04 (record date).")
    expect(r.statement).toContain('A record is not a water test.')
    expect(r.asOf).toEqual({ date: '2025-03-04', basis: 'record date' })
  })

  it('words a non-lead answer with no date as having no usable date', () => {
    const r = map(withClass('non-lead', 'date unavailable'))
    expect(r.statement).toContain(NO_USABLE_DATE)
    expect(r.asOf).toEqual({ note: 'date unavailable' })
  })

  it.each(['layer last edited', 'dataset last updated'])('carries the basis %s', (basis) => {
    const r = map(withClass('lead', { date: '2024-12-31', basis }))
    expect(r.asOf).toEqual({ date: '2024-12-31', basis })
    expect(renderLookup(r)).toContain(`Record date: 2024-12-31 (${basis})`)
  })

  it('reports date not published and date unavailable as words', () => {
    expect(map(withClass('lead', 'date not published')).asOf).toEqual({ note: 'date not published' })
    expect(map(withClass('lead', 'date unavailable')).asOf).toEqual({ note: 'date unavailable' })
  })

  it('refuses a class outside the four', () => {
    const r = map(withClass('bogus'))
    expect(r.state).toBe(SERVICE_STATE)
    expect(r.class).toBeUndefined()
  })

  it('never takes the fetch time as the record date', () => {
    const r = map(withClass('unknown', 'date not published'))
    expect(JSON.stringify(r)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('sides and the whole line', () => {
  it('reports a side with a null class as not classified, with its parts and no class', () => {
    const body = answer()
    body.utilitySide.parts[0].raw = 'Copper'
    const r = map(body)
    const side = r.utilitySide as Json
    expect(side.note).toBe(NOT_CLASSIFIED)
    expect('class' in side).toBe(false)
    expect(side.parts[0].raw).toEqual({ label: QUOTED_LABEL, text: 'Copper' })
    expect(side.parts[0].role).toBe('raise-only')
    const home = r.homeSide as Json
    expect(home.parts[0].raw).toBeNull()
    expect(renderLookup(r)).toContain(`Utility side: ${NOT_CLASSIFIED}`)
  })

  it('reports a classified side with its class', () => {
    const body = answer()
    body.homeSide = { class: 'lead', parts: [{ field: 'PRIVATEMATERIAL', role: 'official', raw: 'Lead', class: 'lead' }] }
    const side = map(body).homeSide as Json
    expect(side.class).toBe('lead')
    expect(side.parts[0].role).toBe('official')
  })

  it('reports a not-published side', () => {
    const body = answer()
    body.utilitySide = 'not-published'
    const r = map(body)
    expect(r.utilitySide).toEqual({ note: NOT_PUBLISHED })
    expect(renderLookup(r)).toContain(`Utility side: ${NOT_PUBLISHED}`)
  })

  it('reports a not-published whole line', () => {
    const body = answer()
    body.wholeLine = 'not-published'
    const r = map(body)
    expect(r.wholeLine).toEqual({ note: NOT_PUBLISHED })
    expect(renderLookup(r)).toContain(`Whole line: ${NOT_PUBLISHED}`)
  })

  it('refuses a side with more than 20 parts', () => {
    const body = answer()
    body.utilitySide.parts = Array.from({ length: 21 }, () => body.homeSide.parts[0])
    expect(map(body).state).toBe(SERVICE_STATE)
  })
})

describe('not-covered', () => {
  it('has no class and no water systems when the reply has none', () => {
    const r = map({ state: 'not-covered' })
    expect(r.state).toBe('not-covered')
    expect(r.waterSystems).toBeUndefined()
    expect(r.statement).toBe(STATE_STATEMENT['not-covered'])
    expectNonAnswer(r)
  })

  it('carries up to 3 water systems, each cut to 9 and 80 characters', () => {
    const systems = Array.from({ length: 3 }, (_, i) => ({ id: `ID${i}`.padEnd(20, '0'), name: `System ${i}`.padEnd(200, 'n') }))
    const r = map({ state: 'not-covered', waterSystems: systems })
    expect(r.waterSystems).toHaveLength(3)
    expect(r.waterSystems![0]!.id.text).toHaveLength(9)
    expect(r.waterSystems![0]!.name.text).toHaveLength(80)
    expectNonAnswer(r)
  })

  it('refuses 4 water systems', () => {
    const four = Array.from({ length: 4 }, () => ({ id: 'A', name: 'B' }))
    expect(map({ state: 'not-covered', waterSystems: four }).state).toBe(SERVICE_STATE)
  })

  it('treats an empty water system list as none', () => {
    expect(map({ state: 'not-covered', waterSystems: [] }).waterSystems).toBeUndefined()
  })
})

describe('could-not-confirm-utility', () => {
  it('maps utility names and pages taken from the recorded cities fixture', () => {
    const cities = (allCities().cities as Json[]).slice(0, 3)
    const utilities = cities.map((c) => ({ name: c.name, publisherPage: c.publisherPage }))
    const r = map({ state: 'could-not-confirm-utility', utilities })
    expect(r.state).toBe('could-not-confirm-utility')
    expect(r.utilities?.map((u) => u.name.text)).toEqual(utilities.map((u) => u.name))
    expect(r.utilities?.map((u) => u.link)).toEqual(utilities.map((u) => new URL(u.publisherPage).href))
    expect(r.statement).toBe(STATE_STATEMENT['could-not-confirm-utility'])
    expectNonAnswer(r)
  })

  it('drops a link that is not https and keeps the name', () => {
    const d = detroitCities().cities[0] as Json
    const r = map({
      state: 'could-not-confirm-utility',
      utilities: [{ name: d.name, publisherPage: 'http://detroitmi.gov/LSLR' }, { name: d.name, publisherPage: '' }],
    })
    expect(r.utilities).toHaveLength(2)
    for (const u of r.utilities!) {
      expect(u.link).toBeUndefined()
      expect('link' in u).toBe(false)
    }
  })

  it('refuses more than 10 utilities', () => {
    const u = { name: 'A', publisherPage: '' }
    expect(map({ state: 'could-not-confirm-utility', utilities: Array.from({ length: 11 }, () => u) }).state).toBe(SERVICE_STATE)
  })
})

describe('one-key and plain states', () => {
  it('source-changed has the fixed wording and no class', () => {
    const r = map({ state: 'source-changed' })
    expect(r.state).toBe('source-changed')
    expect(r.statement).toBe(SOURCE_CHANGED)
    expect(r.statement).toBe(
      'the city changed how it publishes this record, so Aavi is not answering until it is checked',
    )
    expectNonAnswer(r)
  })

  it('source-unavailable differs from the service non-answer', () => {
    const r = map({ state: 'source-unavailable' })
    expect(r.state).toBe('source-unavailable')
    expect(r.statement).toBe(STATE_STATEMENT['source-unavailable'])
    expect(r.statement).not.toBe(SERVICE)
    expectNonAnswer(r)
  })

  it.each(['address-not-found', 'could-not-confirm-unique-match'] as const)('%s is a non-answer with its own wording', (state) => {
    const r = map({ state })
    expect(r.state).toBe(state)
    expect(r.statement).toBe(STATE_STATEMENT[state])
    expectNonAnswer(r)
  })

  it('every plain state has a different statement', () => {
    const plain = ['address-not-found', 'no-exact-match', 'could-not-confirm-unique-match', 'source-unavailable', 'source-changed']
    const statements = plain.map((state) => map({ state }).statement)
    expect(new Set(statements).size).toBe(plain.length)
  })
})

describe('failures and unknown states', () => {
  it('an unknown state is the service non-answer', () => {
    const r = map({ state: 'state-from-the-future' })
    expect(r.state).toBe(SERVICE_STATE)
    expect(r.statement).toBe(SERVICE)
    expectNonAnswer(r)
  })

  it('a reply that is not an object is the service non-answer', () => {
    for (const value of [null, 'answer', 5, [], {}]) expect(map(value).state).toBe(SERVICE_STATE)
  })

  it('a failed call is the service non-answer and carries a valid wait', () => {
    const r = mapLookup({ kind: 'failed', waitSeconds: 30 })
    expect(r.state).toBe(SERVICE_STATE)
    expect(r.waitSeconds).toBe(30)
    expect(r.nextStep).toContain('30 seconds')
    expect(mapLookup({ kind: 'failed' }).waitSeconds).toBeUndefined()
  })

  it('runLookup turns a 500 and a rejection into the service non-answer', async () => {
    const bad = createFakeFetch([respond(() => jsonResponse('{}', { status: 500 }))])
    expect((await runLookup(bad.fetch, { address: 'x' })).structuredContent.state).toBe(SERVICE_STATE)
    const thrown = { fetch: (() => { throw new Error('boom') }) as unknown as typeof fetch }
    expect((await runLookup(thrown.fetch, { address: 'x' })).structuredContent.state).toBe(SERVICE_STATE)
  })

  it('runLookup treats a body over the lookup cap as the service non-answer', async () => {
    const big = JSON.stringify({ state: 'no-exact-match', pad: 'x'.repeat(LOOKUP_RESPONSE_CAP) })
    const fake = createFakeFetch([respond(() => jsonResponse(big))])
    expect((await runLookup(fake.fetch, { address: 'x' })).structuredContent.state).toBe(SERVICE_STATE)
  })
})

describe('shape rules for every state', () => {
  const bodies: Json[] = [
    answer(),
    many(),
    noMatch(),
    { state: 'confirm-address', choices: [many().choices[0]] },
    { state: 'not-covered' },
    { state: 'could-not-confirm-utility', utilities: [] },
    { state: 'address-not-found' },
    { state: 'could-not-confirm-unique-match' },
    { state: 'source-unavailable' },
    { state: 'source-changed' },
    { state: 'something-new' },
  ]

  it('covers every lookup state at least once', () => {
    const seen = new Set(bodies.map((b) => map(b).state))
    for (const s of LOOKUP_STATES) expect(seen.has(s)).toBe(true)
  })

  it('only the answer state has a class key', () => {
    for (const body of bodies) {
      const r = map(body)
      expect(keysDeep(r).has('class')).toBe(r.state === 'answer')
    }
  })

  it('ends every text block with the record notice', () => {
    for (const body of bodies) {
      const text = renderLookup(map(body))
      expect(text.endsWith(NOTICE)).toBe(true)
    }
  })

  it('drops keys that are not documented', () => {
    const body = answer()
    body.extra = 'EXTRA-TOP'
    body.wholeLine.extra = 'EXTRA-PART'
    body.utilitySide.extra = 'EXTRA-SIDE'
    const r = map(body)
    expect(JSON.stringify(r)).not.toContain('EXTRA')
    expect(renderLookup(r)).not.toContain('EXTRA')
  })

  it('drops an unlisted key in a one-key state', () => {
    const r = map({ state: 'source-changed', class: 'non-lead', message: 'EXTRA' })
    expect(JSON.stringify(r)).not.toContain('non-lead')
    expect(JSON.stringify(r)).not.toContain('EXTRA')
  })

  it('does not let a __proto__ key change the result', () => {
    const r = map(JSON.parse('{"state":"no-exact-match","__proto__":{"class":"non-lead"}}'))
    expect(r.state).toBe('no-exact-match')
    expect(keysDeep(r).has('class')).toBe(false)
  })
})
