// Every sentence the server writes is a constant here. None is built from a
// reply. Keep reassurance words out: the test suite scans for them (C4).

export const CLASS_WORDS = [
  'lead',
  'galvanized-requiring-replacement',
  'unknown',
  'non-lead',
] as const
export type ClassWord = (typeof CLASS_WORDS)[number]

export const LOOKUP_REPLY_STATES = [
  'answer',
  'confirm-address',
  'more-than-one-address',
  'not-covered',
  'could-not-confirm-utility',
  'address-not-found',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
  'source-changed',
] as const
export type LookupReplyState = (typeof LOOKUP_REPLY_STATES)[number]

export const SERVICE_STATE = 'service-did-not-answer'
export const LOOKUP_STATES = [...LOOKUP_REPLY_STATES, SERVICE_STATE] as const
export type LookupState = (typeof LOOKUP_STATES)[number]

export const STATS_STATE = 'stats'

export const PART_ROLES = ['official', 'raise-only'] as const
export const AS_OF_BASES = [
  'record date',
  'layer last edited',
  'dataset last updated',
] as const
export const AS_OF_NOTES = ['date not published', 'date unavailable'] as const

// Words the cities route uses for the latest fetch of a city. They are
// protocol values from the reply schema, not sentences shown to a person.
export const CITY_STATUSES = [
  'ok',
  'feed-error',
  'bad-json',
  'transport-limit',
  'bad-count',
  'no-version',
  'bad-spec',
  'too-many-groups',
] as const

export const NOTICE = "This is the water utility's own record, not a water test."

export const SERVICE = 'the lookup service did not answer; try again shortly'
export const wait = (seconds: number): string =>
  `Wait about ${seconds} seconds before trying again.`

export const SOURCE_CHANGED =
  'the city changed how it publishes this record, so Aavi is not answering until it is checked'
export const NOT_CLASSIFIED = 'the city does not classify this side'
export const NOT_PUBLISHED = 'the city does not publish this part'
export const NO_USABLE_DATE = 'the record carries no usable date'

export const CONFIRM_NEXT =
  'Ask the person whether this is their home, then call lookup_address again with confirm set to this exact text.'
export const PICK_NEXT =
  'Ask the person which one is their home, then call lookup_address again with confirm set to that exact text.'
export const CUT_NEXT =
  'The list was cut. If none is their home, ask the person for a fuller address.'

export const CLASS_STATEMENT: Record<Exclude<ClassWord, 'non-lead'>, string> = {
  lead: "The utility's record says lead.",
  'galvanized-requiring-replacement':
    "The utility's record says galvanized, requiring replacement.",
  unknown:
    "The utility's record does not classify this line as lead or non-lead. This is the most common answer.",
}

export const nonLeadStatement = (asOf: string | null): string =>
  `The utility's record says non-lead, as of ${asOf ?? NO_USABLE_DATE}. A record is not a water test.`

export const STATE_STATEMENT = {
  'address-not-found':
    'Census found no address that matches what was typed. Ask the person to check the spelling and add the city and ZIP code.',
  'no-exact-match':
    "The city's list holds no record for exactly this address. This says nothing about the pipe.",
  'could-not-confirm-unique-match':
    "The city's list could not be narrowed to one home, so Aavi gives no answer.",
  'source-unavailable':
    "The city's own server did not answer, so Aavi gives no answer for this address.",
  'not-covered': 'Aavi has no city record source for this address.',
  'could-not-confirm-utility':
    "More than one utility's list could hold this address, so Aavi cannot say which one serves it. Ask the person to use the utility's own lookup page.",
} as const

export const LOOKUP_TOOL_DESCRIPTION =
  "Look up what a US water utility's own record says about the lead service line at one street address. Returns the utility's class for the line, the record's source and date, or a plain non-answer. A record is not a water test."

export const STATS_TOOL_DESCRIPTION =
  "Show published counts from a city's service line inventory: how many lines are lead, galvanized, unknown and non-lead, the unknown share, and the days the counts fell. Counts are published records, not water tests."

// Line labels for the lookup text block. They never come from a reply.
export const LOOKUP_LABELS = {
  matchedAddress: 'Matched address',
  class: 'Class',
  source: 'Source',
  sourceKey: 'Source key',
  sourceLink: 'Source link',
  recordCount: 'Records',
  asOf: 'Record date',
  wholeLine: 'Whole line',
  utilitySide: 'Utility side',
  homeSide: 'Home side',
  choice: 'Choice',
  waterSystem: 'Water system',
  utility: 'Utility',
  link: 'Link',
  field: 'Field',
  role: 'Role',
  raw: 'Raw value',
  partClass: 'Part class',
  noRawValue: 'none',
} as const
