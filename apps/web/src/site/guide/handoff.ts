import type { Class } from '../../client/types'

// The answer a visitor carries from the lookup to the meter check. It lives in this tab's session storage
// only, so it is gone when the tab closes and never reaches a server or a URL.
export const HANDOFF_KEY = 'aavi-meter'

export interface MeterHandoff {
  matchedAddress: string
  sourceKey: string
  utility: string
  recordClass: Class
  // The class words as the answer card shows them, for example "GALVANIZED REQUIRING REPLACEMENT".
  recordWords: string
  recordDate: string
  sourceUrl: string
  // ISO time of the lookup.
  lookedUpAt: string
}

const CLASSES: readonly string[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']
const TEXT_FIELDS = ['matchedAddress', 'sourceKey', 'utility', 'recordWords', 'recordDate', 'sourceUrl', 'lookedUpAt'] as const
const MAX_TEXT = 400

export function parseHandoff(text: string | null): MeterHandoff | null {
  if (text === null) return null
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  for (const field of TEXT_FIELDS) {
    const item = record[field]
    if (typeof item !== 'string' || item === '' || item.length > MAX_TEXT) return null
  }
  if (typeof record.recordClass !== 'string' || !CLASSES.includes(record.recordClass)) return null
  if (!(record.sourceUrl as string).startsWith('https://')) return null
  return {
    matchedAddress: record.matchedAddress as string,
    sourceKey: record.sourceKey as string,
    utility: record.utility as string,
    recordClass: record.recordClass as Class,
    recordWords: record.recordWords as string,
    recordDate: record.recordDate as string,
    sourceUrl: record.sourceUrl as string,
    lookedUpAt: record.lookedUpAt as string,
  }
}

export function writeHandoff(handoff: MeterHandoff): void {
  try {
    window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff))
  } catch {
    // Storage can be off or full. The meter page then simply asks for the address.
  }
}

export function readHandoff(): MeterHandoff | null {
  try {
    return parseHandoff(window.sessionStorage.getItem(HANDOFF_KEY))
  } catch {
    return null
  }
}

export function clearHandoff(): void {
  try {
    window.sessionStorage.removeItem(HANDOFF_KEY)
  } catch {
    // Nothing to clear when storage is off.
  }
}
