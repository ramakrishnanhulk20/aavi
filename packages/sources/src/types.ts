export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

export interface SourceSpec {
  key: string;
  name: string;
  publisherPage: string;
  dialect: 'arcgis';
  endpoint: string;
  locality: { city: string; state: string };
  addressField: string;
  wholeLineField: string;
  utilitySideField: string;
  homeSideField: string;
  excludeField: string;
  excludeValue: string;
  classMap: Readonly<Record<string, Class>>;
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

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;
  // Feed JSON values passed through untouched. A null stays null.
  wholeLineRaw: unknown;
  utilitySideRaw: unknown;
  homeSideRaw: unknown;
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
