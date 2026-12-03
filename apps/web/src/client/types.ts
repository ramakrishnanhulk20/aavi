// The reply shapes of app/api/lookup, app/api/count and app/api/cities, as the browser sees them.
// Types only. Nothing here imports the engine, so no server code is pulled into the page.

export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead'

export type NotPublished = 'not-published'

export interface PartBody {
  field: string
  role: 'official' | 'raise-only'
  raw: string | null
  class: Class
}

export interface SideBody {
  // null when the utility gives this side no class of its own.
  class: Class | null
  parts: PartBody[]
}

export type AsOfBasis = 'record date' | 'layer last edited' | 'dataset last updated'

export type AsOfBody = 'date not published' | 'date unavailable' | { date: string; basis: AsOfBasis }

export interface AnswerBody {
  state: 'answer'
  matchedAddress: string
  class: Class
  wholeLine: PartBody | NotPublished
  utilitySide: SideBody | NotPublished
  homeSide: SideBody | NotPublished
  recordCount: number
  sourceName: string
  sourceUrl: string
  source: string
  asOf: AsOfBody
}

export interface WaterSystem {
  id: string
  name: string
}

export interface UtilityLink {
  name: string
  // An https address, or the empty string when the utility's page could not be given.
  publisherPage: string
}

export type FixedState =
  | 'address-not-found'
  | 'no-exact-match'
  | 'could-not-confirm-unique-match'
  | 'source-unavailable'
  | 'source-changed'

export type NonAnswerRouteState =
  | { state: 'more-than-one-address'; choices: string[]; choicesCut?: true }
  | { state: 'confirm-address'; choices: [string] }
  | { state: 'not-covered'; waterSystems?: WaterSystem[] }
  | { state: 'could-not-confirm-utility'; utilities: UtilityLink[] }
  | { state: FixedState }

export type RouteState = AnswerBody | NonAnswerRouteState

export interface Refused {
  state: 'refused'
  reason: string
  retryAfterSeconds: number | null
}

export type ParsedReply = RouteState | Refused | { state: 'unreadable' }

export type ClientState = { state: 'offline' } | { state: 'unreadable' } | Refused

// The Lab's own reply for a request with no saved file. It is not a route state and holds no class.
export interface LabMiss {
  state: 'lab-no-saved-reply'
}

export type LookupOutcome = ParsedReply | { state: 'offline' } | LabMiss

export type NonAnswer = NonAnswerRouteState | ClientState | LabMiss

export interface CountBody {
  source: string
  name: string
  askedAt: string
  asOf: AsOfBody
  total: number
  counts: Record<Class, number>
  basis: string
  version: string
}

export interface CityName {
  key: string
  // The utility's name, for the credits.
  name: string
  // The city's own name, for the live count's sentence. null when the registry gives none.
  city: string | null
}

export interface CitiesBody {
  cities: CityName[]
}

export interface DataSource {
  lookup(address: string, confirm?: string): Promise<LookupOutcome>
  count(): Promise<CountBody>
  cities(): Promise<CitiesBody>
}
