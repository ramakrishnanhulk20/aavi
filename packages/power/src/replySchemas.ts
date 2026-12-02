import { z } from 'zod'
import { CITY_KEYS } from './cityKeys.js'
import { AS_OF_BASES, CITY_STATUSES, CLASS_WORDS, PART_ROLES } from './wording.js'

// These schemas describe what apps/web/app/api/lookup/route.ts and
// apps/web/app/api/cities/route.ts send. They are not strict on purpose: a key
// the route adds later is dropped on parse, never passed on. A reply that fails
// a schema becomes the plain non-answer, so a bound here is a refusal, not a cut.

const ClassWord = z.enum(CLASS_WORDS)

const Part = z.object({
  field: z.string(),
  role: z.enum(PART_ROLES),
  raw: z.string().nullable(),
  class: ClassWord,
})

// The route sends a null class for a side that has no official part.
const Side = z.union([
  z.literal('not-published'),
  z.object({ class: ClassWord.nullable(), parts: z.array(Part).max(20) }),
])

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const AsOf = z.union([
  z.literal('date not published'),
  z.literal('date unavailable'),
  z.object({ date: Day, basis: z.enum(AS_OF_BASES) }),
])

const Answer = z.object({
  state: z.literal('answer'),
  matchedAddress: z.string(),
  class: ClassWord,
  wholeLine: z.union([z.literal('not-published'), Part]),
  utilitySide: Side,
  homeSide: Side,
  recordCount: z.number().int().min(0).max(1000),
  sourceName: z.string(),
  // The route sends an empty string when the link is not https.
  sourceUrl: z.string(),
  source: z.string(),
  asOf: AsOf,
})

const ConfirmAddress = z.object({
  state: z.literal('confirm-address'),
  choices: z.array(z.string()).length(1),
})

const MoreThanOneAddress = z.object({
  state: z.literal('more-than-one-address'),
  choices: z.array(z.string()).min(1).max(10),
  choicesCut: z.literal(true).optional(),
})

const NotCovered = z.object({
  state: z.literal('not-covered'),
  waterSystems: z.array(z.object({ id: z.string(), name: z.string() })).max(3).optional(),
})

const CouldNotConfirmUtility = z.object({
  state: z.literal('could-not-confirm-utility'),
  utilities: z
    .array(z.object({ name: z.string(), publisherPage: z.string() }))
    .max(10),
})

const bare = <S extends string>(state: S) => z.object({ state: z.literal(state) })

export const lookupReply = z.discriminatedUnion('state', [
  Answer,
  ConfirmAddress,
  MoreThanOneAddress,
  NotCovered,
  CouldNotConfirmUtility,
  bare('address-not-found'),
  bare('no-exact-match'),
  bare('could-not-confirm-unique-match'),
  bare('source-unavailable'),
  bare('source-changed'),
])
export type LookupReply = z.infer<typeof lookupReply>

const Count = z.number().int().min(0)

const CityDay = z.object({
  day: Day,
  status: z.enum(CITY_STATUSES),
  total: Count.nullable(),
  counts: z
    .object({
      lead: Count,
      'galvanized-requiring-replacement': Count,
      unknown: Count,
      'non-lead': Count,
    })
    .nullable(),
})

const CityEntry = z.object({
  key: z.enum(CITY_KEYS),
  name: z.string(),
  publisherPage: z.string(),
  city: z.string().nullable(),
  state: z.string(),
  status: z.enum(CITY_STATUSES).nullable(),
  takenAt: z.string().nullable(),
  stale: z.boolean(),
  days: z.array(CityDay).max(90),
  countDrops: z.array(Day).max(90),
})

export const citiesReply = z.object({ cities: z.array(CityEntry).max(10) })
export type CitiesReply = z.infer<typeof citiesReply>
export type CityEntryReply = z.infer<typeof CityEntry>
