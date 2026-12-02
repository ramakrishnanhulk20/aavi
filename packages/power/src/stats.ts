import { z } from 'zod'
import { CITY_KEYS } from './cityKeys.js'
import { CITIES_RESPONSE_CAP, CITIES_TIMEOUT_MS, callApi } from './http.js'
import type { ApiOutcome, ApiRequest } from './http.js'
import { httpsLink } from './links.js'
import { CITIES_PATH, ORIGIN } from './origin.js'
import { citiesReply } from './replySchemas.js'
import type { CityEntryReply } from './replySchemas.js'
import { CITY_NAME_CAP, quoted, renderQuoted } from './text.js'
import type { QuotedText } from './text.js'
import { CLASS_WORDS, SERVICE, SERVICE_STATE, STATS_STATE, wait } from './wording.js'
import type { ClassWord } from './wording.js'

export const statsInput = z.strictObject({ city: z.enum([...CITY_KEYS, 'all']) })
export type StatsInput = z.infer<typeof statsInput>
export type StatsAsked = StatsInput['city']

export const STATS_STATEMENT =
  'These are the counts the city published for its service line inventory. They are published counts, not water tests.'

export interface CityStats {
  key: string
  name: QuotedText
  link?: string
  latestStatus: string | null
  latestStatusAt: string | null
  countsAsOf: string | null
  counts: Record<ClassWord, number> | null
  unknownSharePercent: number | null
  stale: boolean
  daysOfHistory: number
  countDropDays: string[]
}

export type StatsResult =
  | { state: typeof STATS_STATE; statement: string; cities: CityStats[] }
  | { state: typeof SERVICE_STATE; statement: string; waitSeconds?: number }

export interface StatsToolOutput {
  content: { type: 'text'; text: string }[]
  structuredContent: StatsResult
}

export function buildStatsRequest(input: StatsInput): ApiRequest {
  const url = new URL(CITIES_PATH, ORIGIN)
  if (input.city !== 'all') url.searchParams.set('source', input.city)
  return {
    method: 'GET',
    url,
    timeoutMs: CITIES_TIMEOUT_MS,
    maxBytes: CITIES_RESPONSE_CAP,
  }
}

function serviceNonAnswer(waitSeconds?: number): StatsResult {
  return waitSeconds === undefined
    ? { state: SERVICE_STATE, statement: SERVICE }
    : { state: SERVICE_STATE, statement: SERVICE, waitSeconds }
}

function mapCity(entry: CityEntryReply): CityStats {
  const days = [...entry.days].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  let latest: { day: string; counts: Record<ClassWord, number> } | null = null
  for (const d of days) {
    if (d.status === 'ok' && d.counts !== null) latest = { day: d.day, counts: d.counts }
  }

  let unknownSharePercent: number | null = null
  if (latest !== null) {
    const sum = CLASS_WORDS.reduce((acc, word) => acc + latest.counts[word], 0)
    if (sum > 0) unknownSharePercent = Math.round((latest.counts.unknown / sum) * 1000) / 10
  }

  const out: CityStats = {
    key: entry.key,
    name: quoted(entry.name, CITY_NAME_CAP),
    latestStatus: entry.status,
    latestStatusAt: entry.takenAt,
    countsAsOf: latest === null ? null : latest.day,
    counts:
      latest === null
        ? null
        : {
            lead: latest.counts.lead,
            'galvanized-requiring-replacement': latest.counts['galvanized-requiring-replacement'],
            unknown: latest.counts.unknown,
            'non-lead': latest.counts['non-lead'],
          },
    unknownSharePercent,
    stale: entry.stale,
    daysOfHistory: entry.days.length,
    countDropDays: [...entry.countDrops],
  }
  const link = httpsLink(entry.publisherPage)
  if (link !== null) out.link = link
  return out
}

export function mapStats(outcome: ApiOutcome, asked: StatsAsked): StatsResult {
  if (outcome.kind === 'failed') return serviceNonAnswer(outcome.waitSeconds)
  const parsed = citiesReply.safeParse(outcome.value)
  if (!parsed.success) return serviceNonAnswer()
  const entries = parsed.data.cities
  if (asked !== 'all') {
    const only = entries[0]
    if (entries.length !== 1 || only === undefined || only.key !== asked) return serviceNonAnswer()
  }
  return { state: STATS_STATE, statement: STATS_STATEMENT, cities: entries.map(mapCity) }
}

function renderCity(city: CityStats): string[] {
  const lines = [`city: ${renderQuoted(city.name)}`, `key: ${city.key}`]
  if (city.link !== undefined) lines.push(`link: ${city.link}`)
  lines.push(`latest status: ${city.latestStatus ?? 'none'}`)
  lines.push(`latest status at: ${city.latestStatusAt ?? 'none'}`)
  if (city.counts === null) {
    lines.push('counts: none from a day with status ok')
  } else {
    lines.push(`counts as of: ${city.countsAsOf ?? 'none'}`)
    for (const word of CLASS_WORDS) lines.push(`${word}: ${city.counts[word]}`)
  }
  lines.push(
    `unknown share percent: ${city.unknownSharePercent === null ? 'none' : city.unknownSharePercent}`,
  )
  lines.push(`stale: ${city.stale}`)
  lines.push(`days of history: ${city.daysOfHistory}`)
  lines.push(`days the counts fell: ${city.countDropDays.length === 0 ? 'none' : city.countDropDays.join(', ')}`)
  return lines
}

export function renderStats(result: StatsResult): string {
  if (result.state === SERVICE_STATE) {
    const lines = [`state: ${result.state}`, result.statement]
    if (result.waitSeconds !== undefined) lines.push(wait(result.waitSeconds))
    return lines.join('\n')
  }
  const lines = [`state: ${result.state}`, result.statement]
  for (const city of result.cities) lines.push('', ...renderCity(city))
  return lines.join('\n')
}

export async function runCityStats(
  fetchImpl: typeof fetch,
  input: unknown,
): Promise<StatsToolOutput> {
  const parsed = statsInput.safeParse(input)
  const result = parsed.success
    ? mapStats(await callApi(fetchImpl, buildStatsRequest(parsed.data)), parsed.data.city)
    : serviceNonAnswer()
  return {
    content: [{ type: 'text', text: renderStats(result) }],
    structuredContent: result,
  }
}
