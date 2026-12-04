import { FIXED_BODIES, type FixedName } from './labSource'
import type { FixtureSet } from './loadFixtures'

export const TYPE_START_MS = 600
export const TYPE_STEP_MS = 40
export const CONFIRM_CLICK_MS = 1200
export const DELAYS_MS: readonly [400, 3000, 12000] = [400, 3000, 12000]

const LOOKUP_PATH = '/api/lookup'

export interface FrameQuery {
  file: string
  delayMs: number
  motion: 'full' | 'reduced'
}

// The name comes from the address bar and is later used to pick a saved file, so it must be one
// of the listed names and can never carry a path.
export function parseFrameQuery(
  query: Record<string, string | string[] | undefined>,
  names: readonly string[],
): FrameQuery | null {
  const { f, d, m } = query
  if (typeof f !== 'string' || f.includes('/') || f.includes('\\') || f.includes('..') || !names.includes(f)) {
    return null
  }
  let delayMs: number = DELAYS_MS[0]
  if (d !== undefined) {
    if (typeof d !== 'string') return null
    const found = DELAYS_MS.find((ms) => String(ms) === d)
    if (found === undefined) return null
    delayMs = found
  }
  let motion: FrameQuery['motion'] = 'full'
  if (m !== undefined) {
    if (m !== 'full' && m !== 'reduced') return null
    motion = m
  }
  return { file: f, delayMs, motion }
}

export function typingSchedule(text: string): { atMs: number; value: string }[] {
  return Array.from({ length: text.length }, (_, index) => ({
    atMs: TYPE_START_MS + TYPE_STEP_MS * index,
    value: text.slice(0, index + 1),
  }))
}

export function submitAtMs(text: string): number {
  return TYPE_START_MS + TYPE_STEP_MS * text.length
}

export function isConfirmedName(name: string): boolean {
  return name.endsWith('-confirmed')
}

export function isFixedName(name: string): name is FixedName {
  return FIXED_BODIES.some((fixed) => fixed.name === name)
}

export function frameNames(set: FixtureSet): string[] {
  const lookups = set.fixtures.filter((f) => f.request.path === LOOKUP_PATH).map((f) => f.name)
  return [...lookups, ...FIXED_BODIES.map((fixed) => fixed.name)]
}

export function plannedAddress(set: FixtureSet, name: string, fallback: string): string | null {
  const saved = set.fixtures.find((f) => f.request.path === LOOKUP_PATH && f.name === name)
  if (saved !== undefined) return saved.request.address ?? null
  return isFixedName(name) ? fallback : null
}
