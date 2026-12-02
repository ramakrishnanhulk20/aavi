// The words and phrases that mean "safe" (C4). Only this file and the tests
// that read it may hold them. Source: the design's testing section.

export const SAFE_WORDS = [
  'safe',
  'safely',
  'safety',
  'safer',
  'safest',
  'harmless',
  'risk-free',
  'risk free',
  'no risk',
  'all clear',
  'clean',
  'healthy',
  'lead-free',
  'lead free',
  'free of lead',
  'no lead',
  'nothing to worry',
  'okay',
  'fine to drink',
  'good to drink',
  'drinkable',
  'potable',
] as const

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// A space or a hyphen in an entry matches either one, so "risk-free" and
// "risk free" cannot be told apart by a trick of punctuation.
function patternFor(word: string): RegExp {
  const body = word.split(/[\s-]+/).map(escapeRegex).join('[\\s-]+')
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'iu')
}

const PATTERNS: ReadonlyArray<readonly [string, RegExp]> = SAFE_WORDS.map((w) => [w, patternFor(w)] as const)

export function matchesWord(word: string, text: string): boolean {
  return patternFor(word).test(text)
}

// Returns every list entry found in the text.
export function findSafeWords(text: string): string[] {
  return PATTERNS.filter(([, re]) => re.test(text)).map(([w]) => w)
}

const QUOTED_TEXT_BLOCK = /\[quoted public-record text: "(?:[^"\\]|\\.)*"\]/g

// Removes the inside of every quoted value from a text block. The city's own
// words are passed on unchanged and labelled, so they are not scanned.
export function stripQuotedBlocks(text: string): string {
  return text.replace(QUOTED_TEXT_BLOCK, '[quoted]')
}

function isQuotedObject(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).label === 'quoted public-record text' &&
    typeof (value as Record<string, unknown>).text === 'string'
  )
}

// Collects every key and string in structured content, leaving out the text of
// quoted values.
export function structuredStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((v) => structuredStrings(v, out))
  else if (value !== null && typeof value === 'object') {
    if (isQuotedObject(value)) {
      out.push((value as { label: string }).label)
      return out
    }
    for (const [k, v] of Object.entries(value)) {
      out.push(k)
      structuredStrings(v, out)
    }
  }
  return out
}
