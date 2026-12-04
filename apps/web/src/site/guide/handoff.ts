import type { Class } from '../../client/types'

// The answer a visitor carries from the lookup to the meter check. It lives in this page's memory only: moving to
// /meter inside the site keeps it, and a reload or a new tab drops it. It never reaches web storage, a server or a URL.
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

let held: MeterHandoff | null = null

export function writeHandoff(handoff: MeterHandoff): void {
  held = handoff
}

export function readHandoff(): MeterHandoff | null {
  return held
}

export function clearHandoff(): void {
  held = null
}
