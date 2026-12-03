import type { CitiesBody, CountBody } from '../client/types'
import { formatDay } from './dayText'

export type Load<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'failed' }

export const COUNT_LOADING_LABEL = 'READING THE LATEST COUNT'
export const COUNT_FAILED_NOTE = 'The live count is not available right now.'
export const CREDITS_LABEL = 'RECORDS FROM'
export const COUNT_UP_MS = 1200

export interface CountView {
  percent: number
  sentence: string
  readLine: string
  recordDateLine: string
}

export function cityNameFor(count: CountBody, cities: CitiesBody | null): string {
  const city = cities?.cities.find((c) => c.key === count.source)?.city
  return typeof city === 'string' && city !== '' ? city : count.name
}

// Newer Node versions put a narrow no-break space before AM and PM. The strip wants a plain one.
function plainSpaces(text: string): string {
  return text.replace(/[  ]/g, ' ')
}

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

function readLineFor(count: CountBody, now: Date, timeZone: string): string {
  const asked = new Date(count.askedAt)
  const time = plainSpaces(
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(asked),
  )
  const base = `READ LIVE FROM ${count.name} AT ${time}`
  if (dayKey(asked, timeZone) === dayKey(now, timeZone)) return base
  const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(asked)
  return `${base} ON ${monthDay}`
}

function recordDateLineFor(asOf: CountBody['asOf']): string {
  if (asOf === 'date not published') return 'THE UTILITY PUBLISHES NO DATE FOR ITS RECORD'
  if (asOf === 'date unavailable') return "THE RECORD'S DATE COULD NOT BE READ"
  const day = formatDay(asOf.date).toUpperCase()
  // The brief's "RECORD {basis}" would read "RECORD RECORD DATE" for this one basis.
  if (asOf.basis === 'record date') return `RECORD DATE ${day}`
  return `RECORD ${asOf.basis.toUpperCase()} ${day}`
}

export function buildCountView(count: CountBody, cities: CitiesBody | null, now: Date, timeZone: string): CountView {
  const grouped = new Intl.NumberFormat('en-US')
  const city = cityNameFor(count, cities)
  return {
    percent: Math.round((count.counts.unknown / count.total) * 100),
    sentence: `of ${city}'s ${grouped.format(count.total)} service lines are unknown in the utility's own record, and ${grouped.format(count.counts.lead)} are lead.`,
    readLine: readLineFor(count, now, timeZone),
    recordDateLine: recordDateLineFor(count.asOf),
  }
}

export function countUpValue(target: number, elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / COUNT_UP_MS))
  return Math.round(target * (1 - (1 - t) ** 3))
}
