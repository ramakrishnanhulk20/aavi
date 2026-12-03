// Feature: site-hero, Property 10: Reply parser totality and shape rejection
// Does not cover: shapes no mutation here produces, such as two changes at once, or how a state is shown.
// The mutator decides on its own, from the kind of change it made, whether the shape is still one the
// route sends. It never asks the parser.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseLookupReply } from '../src/client/lookupReply'
import { readLiveLookups, stateOf } from './helpers/liveFixtures'

type Body = Record<string, unknown>

const seeds = readLiveLookups().map((f) => ({ name: f.name, status: f.status, body: f.body as Body }))
const answerSeeds = seeds.filter((s) => stateOf(s.body) === 'answer')

// Keys the route leaves out when it has nothing to say. Dropping one leaves a shape the route sends.
const OPTIONAL_KEYS = new Set(['choicesCut', 'waterSystems'])
const CLASSES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']

interface Mutated {
  kind: string
  status: number
  body: unknown
  stillValid: boolean
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

const seedArb = fc.constantFrom(...seeds)
const answerArb = fc.constantFrom(...answerSeeds)

function pickKey(body: Body): fc.Arbitrary<string> {
  return fc.constantFrom(...Object.keys(body))
}

const unchanged: fc.Arbitrary<Mutated> = seedArb.map((s) => ({ kind: 'unchanged', status: s.status, body: clone(s.body), stillValid: true }))

const renamed: fc.Arbitrary<Mutated> = seedArb.chain((s) =>
  pickKey(s.body).map((key) => {
    const body: Body = {}
    for (const [k, v] of Object.entries(clone(s.body))) body[k === key ? `${k}X` : k] = v
    return { kind: `rename ${key}`, status: s.status, body, stillValid: false }
  }),
)

const removed: fc.Arbitrary<Mutated> = seedArb.chain((s) =>
  pickKey(s.body).map((key) => {
    const body = clone(s.body)
    delete body[key]
    return { kind: `remove ${key}`, status: s.status, body, stillValid: OPTIONAL_KEYS.has(key) }
  }),
)

// No field of any reply accepts both a number and a string, so swapping the two always breaks it.
const retyped: fc.Arbitrary<Mutated> = seedArb.chain((s) =>
  pickKey(s.body).map((key) => {
    const body = clone(s.body)
    body[key] = typeof body[key] === 'number' ? '7' : 7
    return { kind: `retype ${key}`, status: s.status, body, stillValid: false }
  }),
)

const extraKey: fc.Arbitrary<Mutated> = fc
  .tuple(seedArb, fc.constantFrom('note', 'class2', 'html', 'debug'), fc.oneof(fc.string(), fc.integer(), fc.constant(null)))
  .map(([s, key, value]) => ({ kind: `extra key ${key}`, status: s.status, body: { ...clone(s.body), [key]: value }, stillValid: false }))

const badSourceUrl: fc.Arbitrary<Mutated> = fc
  .tuple(
    answerArb,
    fc.oneof(
      fc.constantFrom('', 'http://x', 'HTTPS://x.example', ' https://x.example', 'javascript:alert(1)', '//x.example', 'ftp://x.example'),
      fc.string().filter((text) => !text.startsWith('https://')),
    ),
  )
  .map(([s, url]) => ({ kind: 'sourceUrl not https', status: s.status, body: { ...clone(s.body), sourceUrl: url }, stillValid: false }))

const otherHttpsUrl: fc.Arbitrary<Mutated> = fc
  .tuple(answerArb, fc.webUrl({ validSchemes: ['https'] }))
  .map(([s, url]) => ({ kind: 'another https sourceUrl', status: s.status, body: { ...clone(s.body), sourceUrl: url }, stillValid: true }))

const otherClass: fc.Arbitrary<Mutated> = fc
  .tuple(answerArb, fc.constantFrom(...CLASSES))
  .map(([s, cls]) => ({ kind: 'another class', status: s.status, body: { ...clone(s.body), class: cls }, stillValid: true }))

const unknownClass: fc.Arbitrary<Mutated> = fc
  .tuple(answerArb, fc.constantFrom('safe', 'copper', 'Lead', '', 'none'))
  .map(([s, cls]) => ({ kind: 'a class the route never sends', status: s.status, body: { ...clone(s.body), class: cls }, stillValid: false }))

const badAsOf: fc.Arbitrary<Mutated> = fc
  .tuple(
    answerArb,
    fc.constantFrom<unknown>(
      'yesterday',
      '',
      null,
      { date: '2024-10-16' },
      { date: '2024-10-16', basis: 'guess' },
      { date: '2024-13-40', basis: 'record date' },
      { date: 'October 16', basis: 'record date' },
      { date: '2024-10-16', basis: 'record date', time: '10:00' },
    ),
  )
  .map(([s, asOf]) => ({ kind: 'asOf the route never sends', status: s.status, body: { ...clone(s.body), asOf }, stillValid: false }))

const goodAsOf: fc.Arbitrary<Mutated> = fc
  .tuple(
    answerArb,
    fc.constantFrom<unknown>(
      'date not published',
      'date unavailable',
      { date: '2024-10-16', basis: 'record date' },
      { date: '2025-02-28', basis: 'layer last edited' },
      { date: '2023-12-31', basis: 'dataset last updated' },
    ),
  )
  .map(([s, asOf]) => ({ kind: 'another asOf the route sends', status: s.status, body: { ...clone(s.body), asOf }, stillValid: true }))

const sideChanged: fc.Arbitrary<Mutated> = fc
  .tuple(
    answerArb,
    fc.constantFrom('utilitySide', 'homeSide'),
    fc.constantFrom<{ value: unknown; ok: boolean }>(
      { value: 'not-published', ok: true },
      { value: { class: null, parts: [] }, ok: true },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'official', raw: null, class: 'lead' }] }, ok: true },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'official', raw: '', class: 'lead' }] }, ok: true },
      { value: 'published', ok: false },
      { value: { class: 'lead' }, ok: false },
      { value: { class: 'lead', parts: 'none' }, ok: false },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'guess', raw: null, class: 'lead' }] }, ok: false },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'official', raw: 4, class: 'lead' }] }, ok: false },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'official', raw: null }] }, ok: false },
      { value: { class: 'lead', parts: [{ field: 'F', role: 'official', raw: null, class: 'lead', html: '<b>' }] }, ok: false },
      { value: { class: 'lead', parts: [], note: 'x' }, ok: false },
    ),
  )
  .map(([s, side, change]) => ({
    kind: `${side} changed`,
    status: s.status,
    body: { ...clone(s.body), [side]: change.value },
    stillValid: change.ok,
  }))

// The route sends every state with status 200. Any other status makes the same body unreadable.
const badStatus: fc.Arbitrary<Mutated> = fc
  .tuple(seedArb, fc.constantFrom(199, 300, 304, 400, 404, 429, 500, 502, 503))
  .map(([s, status]) => ({ kind: `status ${status}`, status, body: clone(s.body), stillValid: false }))

const notAnObject: fc.Arbitrary<Mutated> = fc
  .oneof(fc.constant(null), fc.constant(undefined), fc.string(), fc.integer(), fc.boolean(), fc.array(fc.anything(), { maxLength: 3 }))
  .map((body) => ({ kind: 'not an object', status: 200, body, stillValid: false }))

const mutated = fc.oneof(
  unchanged,
  renamed,
  removed,
  retyped,
  extraKey,
  badSourceUrl,
  otherHttpsUrl,
  otherClass,
  unknownClass,
  badAsOf,
  goodAsOf,
  sideChanged,
  badStatus,
  notAnObject,
)

describe('Feature: site-hero, Property 10: Reply parser totality and shape rejection', () => {
  it('has seeds of every kind the saver recorded', () => {
    expect(seeds.length).toBeGreaterThanOrEqual(14)
    expect(answerSeeds.length).toBeGreaterThanOrEqual(6)
  })

  it('is unreadable exactly when the mutator says the shape is broken, and never throws', () => {
    fc.assert(
      fc.property(mutated, (m) => {
        const parsed = parseLookupReply(m.status, null, m.body)
        if (m.stillValid) {
          expect(parsed.state, m.kind).toBe(stateOf(m.body))
          expect(parsed, m.kind).toEqual(m.body)
        } else {
          expect(parsed, m.kind).toEqual({ state: 'unreadable' })
        }
      }),
      { numRuns: 600 },
    )
  })

  it('never throws on anything at all', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999 }), fc.option(fc.string(), { nil: null }), fc.anything(), (status, header, body) => {
        const parsed = parseLookupReply(status, header, body)
        expect(typeof parsed.state).toBe('string')
      }),
      { numRuns: 300 },
    )
  })
})
