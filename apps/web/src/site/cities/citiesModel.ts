import type { Class } from '../../client/types'
import { CLASS_ORDER } from '../classWords'

// The /api/cities body as the browser reads it. src/cities.ts declares the same shape on the server, but that
// file pulls in the engine, so the page keeps its own copy of the types and checks the reply field by field.
export interface CityDay {
  day: string
  status: string
  total: number | null
  counts: Record<Class, number> | null
}

export interface CityEntry {
  key: string
  name: string
  publisherPage: string
  city: string | null
  state: string
  status: string | null
  takenAt: string | null
  stale: boolean
  days: CityDay[]
  fieldsChangedOn: string[]
  countDrops: string[]
}

export type CityHealth = 'healthy' | 'stale' | 'failed' | 'empty'

export interface CityTrend {
  points: number[]
  firstDay: string
  lastDay: string
  change: number
}

export interface CityTotals {
  total: number
  counts: Record<Class, number>
  cities: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function isDay(value: unknown): value is string {
  return isText(value) && DAY.test(value)
}

function readCounts(value: unknown): Record<Class, number> | null {
  if (!isFields(value)) return null
  const read = {} as Record<Class, number>
  for (const cls of CLASS_ORDER) {
    const n = value[cls]
    if (!isWhole(n)) return null
    read[cls] = n
  }
  return read
}

function readDay(value: unknown): CityDay | null {
  if (!isFields(value) || !isDay(value.day) || !isText(value.status)) return null
  const total = value.total
  if (total !== null && !isWhole(total)) return null
  if (value.counts === null) return { day: value.day, status: value.status, total, counts: null }
  const counts = readCounts(value.counts)
  return counts === null ? null : { day: value.day, status: value.status, total, counts }
}

// Only an https address goes into a link, so a bad reply cannot put a script address in an href.
function isHttpsAddress(value: unknown): value is string {
  if (!isText(value)) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function readDays(list: unknown): string[] | null {
  if (!Array.isArray(list) || !list.every(isDay)) return null
  return [...list]
}

function readEntry(value: unknown): CityEntry | null {
  if (!isFields(value)) return null
  const { key, name, publisherPage, city, state, status, takenAt, stale } = value
  if (!isText(key) || key === '' || !isText(name) || !isHttpsAddress(publisherPage) || !isText(state)) return null
  if (city !== null && !isText(city)) return null
  if (status !== null && !isText(status)) return null
  if (takenAt !== null && !(isText(takenAt) && STAMP.test(takenAt) && Number.isFinite(Date.parse(takenAt)))) return null
  if (typeof stale !== 'boolean' || !Array.isArray(value.days)) return null
  const days: CityDay[] = []
  for (const item of value.days) {
    const day = readDay(item)
    if (day === null) return null
    days.push(day)
  }
  const fieldsChangedOn = readDays(value.fieldsChangedOn)
  const countDrops = readDays(value.countDrops)
  if (fieldsChangedOn === null || countDrops === null) return null
  return { key, name, publisherPage, city, state, status, takenAt, stale, days, fieldsChangedOn, countDrops }
}

// One wrong field anywhere gives null, so the page shows its "did not load" panel and never half a list.
// Keys the page does not read are ignored.
export function parseCityEntries(json: unknown): CityEntry[] | null {
  if (!isFields(json) || !Array.isArray(json.cities)) return null
  const entries: CityEntry[] = []
  for (const item of json.cities) {
    const entry = readEntry(item)
    if (entry === null) return null
    entries.push(entry)
  }
  return entries
}

function byDay(a: CityDay, b: CityDay): number {
  return a.day < b.day ? -1 : a.day > b.day ? 1 : 0
}

// Sorted here as well, so a reply that arrives out of order cannot show an old day as the latest.
function goodDays(entry: CityEntry): (CityDay & { counts: Record<Class, number> })[] {
  const good: (CityDay & { counts: Record<Class, number> })[] = []
  for (const day of [...entry.days].sort(byDay)) {
    if (day.status === 'ok' && day.counts !== null) good.push({ ...day, counts: day.counts })
  }
  return good
}

export function latestOk(entry: CityEntry): CityDay | null {
  return goodDays(entry).at(-1) ?? null
}

function emptyCounts(): Record<Class, number> {
  return { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 }
}

// A good day always carries its total. The sum of the four counts stands in only if a reply ever leaves it null.
export function dayTotal(day: CityDay): number {
  if (day.total !== null) return day.total
  if (day.counts === null) return 0
  return CLASS_ORDER.reduce((sum, cls) => sum + (day.counts as Record<Class, number>)[cls], 0)
}

export function totals(entries: readonly CityEntry[]): CityTotals {
  const sum: CityTotals = { total: 0, counts: emptyCounts(), cities: 0 }
  for (const entry of entries) {
    const day = latestOk(entry)
    if (day === null || day.counts === null) continue
    for (const cls of CLASS_ORDER) sum.counts[cls] += day.counts[cls]
    sum.total += dayTotal(day)
    sum.cities += 1
  }
  return sum
}

// A bar segment or a percent never leaves 0 to 100, even if a reply's counts do not add up to its total.
export function share(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0
  return Math.min(100, (part / whole) * 100)
}

export function health(entry: CityEntry): CityHealth {
  const latest = [...entry.days].sort(byDay).at(-1)
  if (latest === undefined) return 'empty'
  if (latest.status !== 'ok') return 'failed'
  return entry.stale ? 'stale' : 'healthy'
}

export function unknownTrend(entry: CityEntry): CityTrend | null {
  const good = goodDays(entry)
  const first = good[0]
  const last = good.at(-1)
  if (first === undefined || last === undefined || good.length < 2) return null
  const points = good.map((day) => day.counts.unknown)
  return { points, firstDay: first.day, lastDay: last.day, change: last.counts.unknown - first.counts.unknown }
}

export function sortForPage(entries: readonly CityEntry[]): CityEntry[] {
  const keyed = entries.map((entry) => ({ entry, unknown: latestOk(entry)?.counts?.unknown ?? null }))
  keyed.sort((a, b) => {
    if (a.unknown !== null && b.unknown !== null && a.unknown !== b.unknown) return b.unknown - a.unknown
    if (a.unknown === null && b.unknown !== null) return 1
    if (a.unknown !== null && b.unknown === null) return -1
    return a.entry.key < b.entry.key ? -1 : a.entry.key > b.entry.key ? 1 : 0
  })
  return keyed.map((item) => item.entry)
}
