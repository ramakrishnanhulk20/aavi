import type {
  AnswerBody,
  AsOfBasis,
  AsOfBody,
  Class,
  FixedState,
  NotPublished,
  ParsedReply,
  PartBody,
  SideBody,
  UtilityLink,
  WaterSystem,
} from './types'

const CLASSES: readonly string[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']
const BASES: readonly string[] = ['record date', 'layer last edited', 'dataset last updated']
const FIXED_STATES: readonly string[] = [
  'address-not-found',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
  'source-changed',
]

const CHOICES_MAX = 10
const WATER_SYSTEMS_MAX = 3
const UTILITIES_MAX = 10

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// A reply with a key the route never sends is not a reply this page knows how to show.
function hasOnly(value: Fields, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(value)
  return required.every((k) => keys.includes(k)) && keys.every((k) => required.includes(k) || optional.includes(k))
}

function isClass(value: unknown): value is Class {
  return typeof value === 'string' && CLASSES.includes(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isHttps(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('https://')
}

function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (m === null) return false
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function readPart(value: unknown): PartBody | null {
  if (!isFields(value) || !hasOnly(value, ['field', 'role', 'raw', 'class'])) return null
  const { field, role, raw } = value
  if (typeof field !== 'string') return null
  if (role !== 'official' && role !== 'raise-only') return null
  if (raw !== null && typeof raw !== 'string') return null
  if (!isClass(value.class)) return null
  return { field, role, raw, class: value.class }
}

function readSide(value: unknown): SideBody | NotPublished | null {
  if (value === 'not-published') return value
  if (!isFields(value) || !hasOnly(value, ['class', 'parts'])) return null
  if (value.class !== null && !isClass(value.class)) return null
  if (!Array.isArray(value.parts)) return null
  const parts: PartBody[] = []
  for (const item of value.parts) {
    const part = readPart(item)
    if (part === null) return null
    parts.push(part)
  }
  return { class: value.class, parts }
}

export function readAsOf(value: unknown): AsOfBody | null {
  if (value === 'date not published' || value === 'date unavailable') return value
  if (!isFields(value) || !hasOnly(value, ['date', 'basis'])) return null
  if (!isCalendarDay(value.date)) return null
  if (typeof value.basis !== 'string' || !BASES.includes(value.basis)) return null
  return { date: value.date, basis: value.basis as AsOfBasis }
}

const ANSWER_KEYS = [
  'state',
  'matchedAddress',
  'class',
  'wholeLine',
  'utilitySide',
  'homeSide',
  'recordCount',
  'sourceName',
  'sourceUrl',
  'source',
  'asOf',
]

function readAnswer(body: Fields): AnswerBody | null {
  if (!hasOnly(body, ANSWER_KEYS)) return null
  if (!isText(body.matchedAddress) || !isClass(body.class)) return null
  const wholeLine = body.wholeLine === 'not-published' ? body.wholeLine : readPart(body.wholeLine)
  const utilitySide = readSide(body.utilitySide)
  const homeSide = readSide(body.homeSide)
  const asOf = readAsOf(body.asOf)
  if (wholeLine === null || utilitySide === null || homeSide === null || asOf === null) return null
  if (typeof body.recordCount !== 'number' || !Number.isInteger(body.recordCount) || body.recordCount < 1) return null
  if (!isText(body.sourceName) || typeof body.source !== 'string') return null
  // A source link that is not https is never shown as a link, so the whole answer is refused.
  if (!isHttps(body.sourceUrl)) return null
  return {
    state: 'answer',
    matchedAddress: body.matchedAddress,
    class: body.class,
    wholeLine,
    utilitySide,
    homeSide,
    recordCount: body.recordCount,
    sourceName: body.sourceName,
    sourceUrl: body.sourceUrl,
    source: body.source,
    asOf,
  }
}

function readChoices(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) return null
  return value.every(isText) ? [...value] : null
}

function readWaterSystems(value: unknown): WaterSystem[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > WATER_SYSTEMS_MAX) return null
  const systems: WaterSystem[] = []
  for (const item of value) {
    if (!isFields(item) || !hasOnly(item, ['id', 'name']) || !isText(item.id) || !isText(item.name)) return null
    systems.push({ id: item.id, name: item.name })
  }
  return systems
}

function readUtilities(value: unknown): UtilityLink[] | null {
  if (!Array.isArray(value) || value.length > UTILITIES_MAX) return null
  const utilities: UtilityLink[] = []
  for (const item of value) {
    if (!isFields(item) || !hasOnly(item, ['name', 'publisherPage']) || !isText(item.name)) return null
    if (item.publisherPage !== '' && !isHttps(item.publisherPage)) return null
    utilities.push({ name: item.name, publisherPage: item.publisherPage })
  }
  return utilities
}

function readRouteState(body: Fields): ParsedReply | null {
  switch (body.state) {
    case 'answer':
      return readAnswer(body)
    case 'more-than-one-address': {
      if (!hasOnly(body, ['state', 'choices'], ['choicesCut'])) return null
      const choices = readChoices(body.choices, CHOICES_MAX)
      if (choices === null) return null
      if (!('choicesCut' in body)) return { state: 'more-than-one-address', choices }
      return body.choicesCut === true ? { state: 'more-than-one-address', choices, choicesCut: true } : null
    }
    case 'confirm-address': {
      if (!hasOnly(body, ['state', 'choices'])) return null
      const choices = readChoices(body.choices, 1)
      return choices === null ? null : { state: 'confirm-address', choices: [choices[0] as string] }
    }
    case 'not-covered': {
      if (!hasOnly(body, ['state'], ['waterSystems'])) return null
      if (!('waterSystems' in body)) return { state: 'not-covered' }
      const waterSystems = readWaterSystems(body.waterSystems)
      return waterSystems === null ? null : { state: 'not-covered', waterSystems }
    }
    case 'could-not-confirm-utility': {
      if (!hasOnly(body, ['state', 'utilities'])) return null
      const utilities = readUtilities(body.utilities)
      return utilities === null ? null : { state: 'could-not-confirm-utility', utilities }
    }
    default:
      if (typeof body.state === 'string' && FIXED_STATES.includes(body.state) && hasOnly(body, ['state'])) {
        return { state: body.state as FixedState }
      }
      return null
  }
}

// Whole seconds as plain digits, 1 or more. A date, a decimal, a sign or a blank reads as no value.
export function readRetryAfter(header: string | null): number | null {
  if (typeof header !== 'string' || !/^[1-9]\d{0,8}$/.test(header)) return null
  return Number(header)
}

// Total: every input gives one named state. A shape this page does not know is `unreadable`, which
// carries no class, so a misread reply can never be shown as an answer.
export function parseLookupReply(status: number, retryAfterHeader: string | null, json: unknown): ParsedReply {
  if (!isFields(json)) return { state: 'unreadable' }
  if (status >= 200 && status <= 299) return readRouteState(json) ?? { state: 'unreadable' }
  if (json.state === 'refused' && hasOnly(json, ['state', 'reason']) && typeof json.reason === 'string') {
    return { state: 'refused', reason: json.reason, retryAfterSeconds: readRetryAfter(retryAfterHeader) }
  }
  return { state: 'unreadable' }
}
