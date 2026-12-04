import type { CitiesBody, CountBody } from '../client/types'

export type Load<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'failed' }

export const COUNT_UP_MS = 1200

export function cityNameFor(count: CountBody, cities: CitiesBody | null): string {
  const city = cities?.cities.find((c) => c.key === count.source)?.city
  return typeof city === 'string' && city !== '' ? city : count.name
}

export function countUpValue(target: number, elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / COUNT_UP_MS))
  return Math.round(target * (1 - (1 - t) ** 3))
}
