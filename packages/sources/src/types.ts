export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

// One published field and the map from its whole trimmed value to a class. Values not in the map read unknown (C1).
export interface Part {
  field: string;
  classMap: Readonly<Record<string, Class>>;
}

export interface SourceSpec {
  key: string;
  name: string;
  publisherPage: string;
  dialect: 'arcgis';
  endpoint: string;
  locality: { city: string; state: string };
  addressField: string;
  excludeField: string;
  excludeValue: string;
  wholeLine: Part;
  utilitySide?: Part;
  homeSide?: Part;
}

export type NonAnswerState =
  | 'address-not-found'
  | 'more-than-one-address'
  | 'no-exact-match'
  | 'could-not-confirm-unique-match'
  | 'source-unavailable';

// The only property is `state`. A class here would let a failure read as a result (C3).
export interface NonAnswer {
  readonly state: NonAnswerState;
}

// raw is the Feed JSON value untouched. A null stays null.
export interface PartResult {
  raw: unknown;
  class: Class;
}

// 'not-published' means the city's spec declares no such side, which is different from an unknown value.
export type SideResult = PartResult | 'not-published';

export interface RecordResult {
  overall: Class;
  wholeLine: PartResult;
  utilitySide: SideResult;
  homeSide: SideResult;
}

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;
  wholeLine: PartResult;
  utilitySide: SideResult;
  homeSide: SideResult;
  recordCount: number;
  sourceName: string;
  sourceUrl: string;
  // The feed publishes no record date, so this is fixed text and never our fetch time (C5).
  asOf: 'date not published';
}

export type LookupResult = Answer | NonAnswer;

export interface Deps {
  fetch?: typeof fetch;
  now?: () => Date;
  randomInt?: (maxExclusive: number) => number;
}

export interface GeocoderAddressComponents {
  zip?: unknown;
  streetName?: unknown;
  preQualifier?: unknown;
  preDirection?: unknown;
  preType?: unknown;
  [key: string]: unknown;
}

export interface GeocoderMatch {
  matchedAddress: string;
  addressComponents: GeocoderAddressComponents;
}

export interface Census {
  source: string;
  takenAt: string;
  version: string;
  total: number;
  counts: Record<Class, number>;
  rawCounts: Record<string, number>;
}
