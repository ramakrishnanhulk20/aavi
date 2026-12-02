export const RAW_VALUE_CAP = 120
export const FIELD_NAME_CAP = 120
export const SOURCE_NAME_CAP = 120
export const UTILITY_NAME_CAP = 120
export const CITY_NAME_CAP = 120
export const MATCHED_ADDRESS_CAP = 200
export const CHOICE_CAP = 200
export const WATER_SYSTEM_NAME_CAP = 80
export const WATER_SYSTEM_ID_CAP = 9

export const QUOTED_LABEL = 'quoted public-record text'

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g

// A run of them, not one: a second pass would otherwise drop another and break idempotence.
const TRAILING_HIGH_SURROGATES = /[\ud800-\udbff]+$/

export interface QuotedText {
  label: 'quoted public-record text'
  text: string
}

// Characters are removed before the cut, so cleaning twice gives the same result as once.
export function cleanText(value: unknown, cap: number): string {
  if (typeof value !== 'string') return ''
  const limit = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0
  return value.replace(CONTROL_CHARS, '').slice(0, limit).replace(TRAILING_HIGH_SURROGATES, '')
}

export function quoted(value: unknown, cap: number): QuotedText {
  return { label: QUOTED_LABEL, text: cleanText(value, cap) }
}

// JSON.stringify escapes quotes and backslashes, so the text cannot end the quotation.
export function renderQuoted(q: QuotedText): string {
  return `[${QUOTED_LABEL}: ${JSON.stringify(q.text)}]`
}
