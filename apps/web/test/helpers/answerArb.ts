// A fast-check generator for answer replies. It builds input shapes only and calls no product code.
// Reply text is drawn from a small alphabet that cannot spell a banned word, so a scan of the
// generated view judges Aavi's own words and not a made-up record value.
import fc from 'fast-check'
import type { AnswerBody, AsOfBody, Class, PartBody, SideBody } from '../../src/client/types'

export const CLASS_LIST: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']

export const classArb: fc.Arbitrary<Class> = fc.constantFrom(...CLASS_LIST)

export const replyTextArb: fc.Arbitrary<string> = fc.stringMatching(/^[XKZ0-9][XKZ0-9 ]{0,11}$/)

export const rawArb: fc.Arbitrary<string | null> = fc.oneof(fc.constant(null), fc.constant(''), replyTextArb)

export const partArb: fc.Arbitrary<PartBody> = fc.record({
  field: replyTextArb,
  role: fc.constantFrom<'official' | 'raise-only'>('official', 'raise-only'),
  raw: rawArb,
  class: classArb,
})

export const sideArb: fc.Arbitrary<SideBody | 'not-published'> = fc.oneof(
  fc.constant<'not-published'>('not-published'),
  fc.record({
    class: fc.option(classArb, { nil: null }),
    parts: fc.array(partArb, { maxLength: 3 }),
  }),
)

export const dayArb: fc.Arbitrary<string> = fc
  .date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2030-12-31T00:00:00Z'), noInvalidDate: true })
  .map((d) => d.toISOString().slice(0, 10))

export const asOfArb: fc.Arbitrary<AsOfBody> = fc.oneof(
  fc.constant<AsOfBody>('date not published'),
  fc.constant<AsOfBody>('date unavailable'),
  fc.record({
    date: dayArb,
    basis: fc.constantFrom<'record date' | 'layer last edited' | 'dataset last updated'>(
      'record date',
      'layer last edited',
      'dataset last updated',
    ),
  }),
)

export const answerArb: fc.Arbitrary<AnswerBody> = fc.record({
  state: fc.constant<'answer'>('answer'),
  matchedAddress: replyTextArb,
  class: classArb,
  wholeLine: fc.oneof(fc.constant<'not-published'>('not-published'), partArb),
  utilitySide: sideArb,
  homeSide: sideArb,
  recordCount: fc.integer({ min: 1, max: 5 }),
  sourceName: replyTextArb,
  sourceUrl: fc.constant('https://example.org/record'),
  source: fc.constantFrom('detroit', 'akron', 'dc'),
  asOf: asOfArb,
})

// Every string anywhere inside a value, for a scan that does not care how the value was built.
export function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsIn)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(stringsIn)
  return []
}

// The banned strings. Words are matched in any letter case, and the long dash by its character code.
export const BANNED_WORDS: readonly string[] = [
  'safe',
  'no lead',
  'lead-free',
  'clean',
  'seamless',
  'robust',
  'leverage',
  'unlock',
  'empower',
]
export const LONG_DASH = String.fromCharCode(0x2014)

export function bannedIn(text: string): string[] {
  const lower = text.toLowerCase()
  const found = BANNED_WORDS.filter((word) => lower.includes(word))
  return text.includes(LONG_DASH) ? [...found, 'long dash'] : found
}
