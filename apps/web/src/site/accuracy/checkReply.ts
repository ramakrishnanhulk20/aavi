import { readAsOf, readRetryAfter } from '../../client/lookupReply'
import type { AsOfBody, Class } from '../../client/types'
import { formatDay } from '../../ui/dayText'

export interface CheckPartBody {
  raw: string
  // null for a side the utility gives no class of its own.
  class: Class | null
}

export interface CheckRowBody {
  rowId: string
  parts: { wholeLine?: CheckPartBody; utilitySide?: CheckPartBody; homeSide?: CheckPartBody }
  class: Class
}

export type CheckReply =
  | { kind: 'rows'; source: string; asOf: AsOfBody; rows: CheckRowBody[] }
  | { kind: 'failed'; state: 'source-unavailable' | 'source-changed' }
  | { kind: 'refused'; retryAfterSeconds: number | null }
  | { kind: 'unreadable' }

const CLASSES: readonly string[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']
const PART_NAMES = ['wholeLine', 'utilitySide', 'homeSide'] as const
// The route draws five rows and cuts anything longer. A gap in a city's ids can leave fewer.
const MAX_ROWS = 5

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Fields, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isClass(value: unknown): value is Class {
  return typeof value === 'string' && CLASSES.includes(value)
}

function readPart(value: unknown): CheckPartBody | null {
  if (!isFields(value) || !hasExactKeys(value, ['raw', 'class'])) return null
  if (typeof value.raw !== 'string') return null
  if (value.class !== null && !isClass(value.class)) return null
  return { raw: value.raw, class: value.class }
}

function readRow(value: unknown): CheckRowBody | null {
  if (!isFields(value) || !hasExactKeys(value, ['rowId', 'parts', 'class'])) return null
  if (typeof value.rowId !== 'string' || value.rowId === '') return null
  if (!isClass(value.class) || !isFields(value.parts)) return null
  const names = Object.keys(value.parts)
  // A row with no part at all is not one the sampler can make.
  if (names.length === 0) return null
  const parts: CheckRowBody['parts'] = {}
  for (const name of names) {
    if (!(PART_NAMES as readonly string[]).includes(name)) return null
    const part = readPart(value.parts[name])
    if (part === null) return null
    parts[name as (typeof PART_NAMES)[number]] = part
  }
  return { rowId: value.rowId, parts, class: value.class }
}

// Total: every input gives one of four kinds. A reply this page does not know is `unreadable`, which carries
// no class, so a misread reply can never be shown as a row.
export function parseCheckReply(status: number, json: unknown, retryAfterHeader: string | null = null): CheckReply {
  if (!isFields(json)) return { kind: 'unreadable' }

  if (status >= 200 && status <= 299) {
    if (hasExactKeys(json, ['state'])) {
      return json.state === 'source-unavailable' || json.state === 'source-changed'
        ? { kind: 'failed', state: json.state }
        : { kind: 'unreadable' }
    }
    if (!hasExactKeys(json, ['source', 'asOf', 'rows'])) return { kind: 'unreadable' }
    if (typeof json.source !== 'string' || json.source === '') return { kind: 'unreadable' }
    const asOf = readAsOf(json.asOf)
    if (asOf === null || !Array.isArray(json.rows) || json.rows.length > MAX_ROWS) return { kind: 'unreadable' }
    const rows: CheckRowBody[] = []
    for (const item of json.rows) {
      const row = readRow(item)
      if (row === null) return { kind: 'unreadable' }
      rows.push(row)
    }
    // A feed that gave no usable row is shown the same way as a feed that did not answer.
    if (rows.length === 0) return { kind: 'failed', state: 'source-unavailable' }
    return { kind: 'rows', source: json.source, asOf, rows }
  }

  if (hasExactKeys(json, ['state', 'reason']) && json.state === 'refused' && typeof json.reason === 'string') {
    return { kind: 'refused', retryAfterSeconds: readRetryAfter(retryAfterHeader) }
  }
  return { kind: 'unreadable' }
}

export interface CityListEntry {
  key: string
  name: string
  city: string | null
  publisherPage: string
}

// The word a visitor knows the utility by: its city when the registry names one, else the utility's own name.
export function cityLabel(city: CityListEntry): string {
  return city.city ?? city.name
}

// Reads only what the picker and the source link need. The rest of the cities body is the Cities page's to read.
export function parseCityList(json: unknown): CityListEntry[] | null {
  if (!isFields(json) || !Array.isArray(json.cities) || json.cities.length === 0) return null
  const list: CityListEntry[] = []
  for (const item of json.cities) {
    if (!isFields(item)) return null
    const { key, name, city, publisherPage } = item
    if (typeof key !== 'string' || key === '' || typeof name !== 'string' || name === '') return null
    if (city !== null && typeof city !== 'string') return null
    if (typeof publisherPage !== 'string' || !publisherPage.startsWith('https://')) return null
    list.push({ key, name, city, publisherPage })
  }
  return list
}

// The answer card words a date by what it is the date of. This keeps those three meanings in a short sentence.
export function recordDateSentence(name: string, asOf: AsOfBody): string {
  if (asOf === 'date not published' || asOf === 'date unavailable') return `${name}, ${asOf}.`
  const day = formatDay(asOf.date)
  switch (asOf.basis) {
    case 'record date':
      return `${name}, record date ${day}.`
    case 'layer last edited':
      return `${name}, map layer last edited ${day}.`
    case 'dataset last updated':
      return `${name}, dataset last updated ${day}.`
  }
}

export function utcClock(ms: number): string {
  const at = new Date(ms)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`
}

export function drawProblemText(label: string, reply: Exclude<CheckReply, { kind: 'rows' }>): string {
  switch (reply.kind) {
    case 'failed':
      return reply.state === 'source-changed'
        ? `The ${label} feed changed shape, so Aavi stops reading it until a person checks the change. Pick another utility to draw from.`
        : `The ${label} feed did not answer in time. Try again, or pick another utility.`
    case 'refused':
      return reply.retryAfterSeconds === null
        ? 'Too many draws from this browser. Try again in a minute.'
        : `Too many draws from this browser. Try again in ${reply.retryAfterSeconds} ${reply.retryAfterSeconds === 1 ? 'second' : 'seconds'}.`
    case 'unreadable':
      return 'No reply came back. Check your connection and try again.'
  }
}
