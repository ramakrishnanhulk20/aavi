import { lookup } from './lookup'
import { readAsOf } from './lookupReply'
import type { CitiesBody, CityName, Class, CountBody, DataSource } from './types'

const COUNT_KEYS: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

// The count route also answers 200 with a state and no number. That is not a count.
export function parseCountBody(json: unknown): CountBody | null {
  if (!isFields(json)) return null
  const { source, name, askedAt, total, counts, basis, version } = json
  if (typeof source !== 'string' || typeof name !== 'string' || name === '') return null
  if (typeof askedAt !== 'string' || Number.isNaN(Date.parse(askedAt))) return null
  const asOf = readAsOf(json.asOf)
  if (asOf === null) return null
  if (!isWhole(total) || total < 1 || !isFields(counts)) return null
  const read = {} as Record<Class, number>
  for (const key of COUNT_KEYS) {
    const n = counts[key]
    if (!isWhole(n) || n > total) return null
    read[key] = n
  }
  if (typeof basis !== 'string' || typeof version !== 'string') return null
  return { source, name, askedAt, asOf, total, counts: read, basis, version }
}

export function parseCitiesBody(json: unknown): CitiesBody | null {
  if (!isFields(json) || !Array.isArray(json.cities)) return null
  const cities: CityName[] = []
  for (const item of json.cities) {
    if (!isFields(item) || typeof item.key !== 'string' || typeof item.name !== 'string' || item.name === '') return null
    const city = item.city === undefined || item.city === null || item.city === '' ? null : item.city
    if (city !== null && typeof city !== 'string') return null
    cities.push({ key: item.key, name: item.name, city })
  }
  return { cities }
}

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(path)
  if (response.status !== 200) throw new Error('not available')
  return response.json()
}

// The default source of the first screen: the site's own three routes.
export const networkSource: DataSource = {
  lookup: (address, confirm) => lookup(address, confirm),
  async count() {
    const body = parseCountBody(await getJson('/api/count'))
    if (body === null) throw new Error('not available')
    return body
  },
  async cities() {
    const body = parseCitiesBody(await getJson('/api/cities'))
    if (body === null) throw new Error('not available')
    return body
  },
}
