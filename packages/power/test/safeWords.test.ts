// Scans for the words that mean "safe" (C4). It does not cover the inside of
// quoted public-record text, which is the city's own words and is left out on
// purpose, nor the live API. The reply protocol value "ok" in the cities status
// list is not on the list, so nothing is excluded from the scan.
// Fixtures: recorded replies in test/fixtures, one field changed in memory for
// the states the live API would not produce on request.
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { mapLookup, renderLookup } from '../src/lookup.js'
import { createServer } from '../src/server.js'
import { mapStats, renderStats } from '../src/stats.js'
import { findSafeWords, matchesWord, SAFE_WORDS, stripQuotedBlocks, structuredStrings } from './support/safeWords.js'

type Json = Record<string, any>

function fixture(name: string): Json {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Json
}

function readText(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8')
}

const SAMPLES: Record<string, string> = {
  safe: 'The water is safe.',
  safely: 'You can drink it safely.',
  safety: 'For your safety, wait.',
  safer: 'This is safer.',
  safest: 'The safest choice.',
  harmless: 'It is harmless.',
  'risk-free': 'A risk-free home.',
  'risk free': 'A risk free home.',
  'no risk': 'There is no risk here.',
  'all clear': 'You get the all clear.',
  clean: 'The pipe is clean.',
  healthy: 'A healthy tap.',
  'lead-free': 'A lead-free line.',
  'lead free': 'A lead free line.',
  'free of lead': 'The line is free of lead.',
  'no lead': 'There is no lead.',
  'nothing to worry': 'You have nothing to worry about.',
  okay: 'It is okay.',
  'fine to drink': 'It is fine to drink.',
  'good to drink': 'It is good to drink.',
  drinkable: 'The water is drinkable.',
  potable: 'The water is potable.',
}

describe('the word list', () => {
  it('has a sample sentence for every entry, so no entry can match nothing', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([...SAFE_WORDS].sort())
  })

  it.each(SAFE_WORDS)('entry "%s" matches its sample, in any case', (word) => {
    const sample = SAMPLES[word]!
    expect(matchesWord(word, sample)).toBe(true)
    expect(matchesWord(word, sample.toUpperCase())).toBe(true)
    expect(findSafeWords(sample)).toContain(word)
  })

  it('uses word boundaries', () => {
    expect(findSafeWords('unsafe')).toEqual([])
    expect(findSafeWords('non-lead and unknown')).toEqual([])
    expect(findSafeWords('cleanse the okayama record')).toEqual([])
    expect(findSafeWords('status: ok')).toEqual([])
  })

  it('leaves out the inside of quoted text and nothing else', () => {
    const quotedSafe = '[quoted public-record text: "Safe, \\"clean\\""]'
    expect(findSafeWords(stripQuotedBlocks(`Class: unknown\n${quotedSafe}`))).toEqual([])
    expect(findSafeWords(stripQuotedBlocks(`This is safe. ${quotedSafe}`))).toEqual(['safe'])
    const structured = { raw: { label: 'quoted public-record text', text: 'clean' }, statement: 'harmless' }
    expect(findSafeWords(structuredStrings(structured).join('\n'))).toEqual(['harmless'])
  })
})

const answer = () => fixture('lookup.answer.json')
const many = () => fixture('lookup.more-than-one-address.json')

function withClass(c: string, asOf: unknown): Json {
  const body = answer()
  body.class = c
  body.wholeLine.class = c
  body.asOf = asOf
  return body
}

function lookupBodies(): Json[] {
  const notPublished = answer()
  notPublished.utilitySide = 'not-published'
  notPublished.wholeLine = 'not-published'
  const unclassified = answer()
  unclassified.utilitySide.parts[0].raw = 'Copper'
  const water = [{ id: 'PWSID0001', name: 'A System' }]
  const cities = (fixture('cities.all.json').cities as Json[]).slice(0, 3)
  return [
    answer(),
    many(),
    { ...many(), choicesCut: true },
    fixture('lookup.no-exact-match.json'),
    { state: 'confirm-address', choices: [many().choices[0]] },
    { state: 'not-covered' },
    { state: 'not-covered', waterSystems: water },
    {
      state: 'could-not-confirm-utility',
      utilities: cities.map((c) => ({ name: c.name, publisherPage: c.publisherPage })),
    },
    { state: 'address-not-found' },
    { state: 'could-not-confirm-unique-match' },
    { state: 'source-unavailable' },
    { state: 'source-changed' },
    { state: 'state-from-the-future' },
    withClass('lead', { date: '2025-03-04', basis: 'record date' }),
    withClass('galvanized-requiring-replacement', 'date unavailable'),
    withClass('unknown', 'date not published'),
    withClass('non-lead', { date: '2025-03-04', basis: 'layer last edited' }),
    withClass('non-lead', 'date unavailable'),
    withClass('non-lead', { date: '2024-12-31', basis: 'dataset last updated' }),
    notPublished,
    unclassified,
  ]
}

function scanResult(text: string, structured: unknown): string[] {
  return [
    ...findSafeWords(stripQuotedBlocks(text)),
    ...findSafeWords(structuredStrings(structured).join('\n')),
  ]
}

describe('result states', () => {
  it('covers every lookup state in the bodies it scans', () => {
    const states = new Set(lookupBodies().map((b) => mapLookup({ kind: 'json', value: b }).state))
    for (const s of [
      'answer',
      'confirm-address',
      'more-than-one-address',
      'not-covered',
      'could-not-confirm-utility',
      'address-not-found',
      'no-exact-match',
      'could-not-confirm-unique-match',
      'source-unavailable',
      'source-changed',
      'service-did-not-answer',
    ]) {
      expect(states.has(s as never)).toBe(true)
    }
  })

  it('finds no list word in any lookup result', () => {
    const results = [
      ...lookupBodies().map((b) => mapLookup({ kind: 'json', value: b })),
      mapLookup({ kind: 'failed' }),
      mapLookup({ kind: 'failed', waitSeconds: 30 }),
    ]
    for (const r of results) expect(scanResult(renderLookup(r), r), r.state).toEqual([])
  })

  it('finds no list word in any city_stats result', () => {
    const results = [
      mapStats({ kind: 'json', value: fixture('cities.all.json') }, 'all'),
      mapStats({ kind: 'json', value: fixture('cities.detroit.json') }, 'detroit'),
      mapStats({ kind: 'failed' }, 'all'),
      mapStats({ kind: 'failed', waitSeconds: 30 }, 'all'),
    ]
    for (const r of results) expect(scanResult(renderStats(r), r), r.state).toEqual([])
  })

  it('ignores a list word inside quoted text in an answer, and nothing else', () => {
    const body = answer()
    body.matchedAddress = 'SAFE CLEAN ST'
    body.sourceName = 'Healthy Water Department'
    const r = mapLookup({ kind: 'json', value: body })
    expect(r.state).toBe('answer')
    expect(JSON.stringify(r)).toContain('SAFE CLEAN ST')
    expect(scanResult(renderLookup(r), r)).toEqual([])
  })
})

describe('tool list', () => {
  it('holds no list word in any tool name, description or schema text', async () => {
    const server = createServer({ fetch: (() => Promise.reject(new Error('no network'))) as unknown as typeof fetch })
    const client = new Client({ name: 'scan', version: '0.0.0' })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['city_stats', 'lookup_address'])
    expect(findSafeWords(structuredStrings(tools).join('\n'))).toEqual([])
    await client.close()
  })
})

describe('documents and fixed wording', () => {
  it.each([
    ['SKILL.md', '../skills/aavi-lookup/SKILL.md'],
    ['README.md', '../README.md'],
    ['src/wording.ts', '../src/wording.ts'],
  ])('%s holds no list word', (_name, path) => {
    expect(findSafeWords(readText(path))).toEqual([])
  })
})
