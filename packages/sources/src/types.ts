export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

// One published field and the map from its whole trimmed value to a class. Values not in the map read unknown (C1).
export interface Part {
  field: string;
  classMap: Readonly<Record<string, Class>>;
}

// A side may declare the city's own status (official), fields that can only raise the answer (raiseOnly), or both.
export interface Side {
  official?: Part;
  raiseOnly?: readonly Part[];
}

export type AsOfSpec =
  | { kind: 'none' }
  | { kind: 'row-field'; field: string }
  | { kind: 'layer-edit' };

export type AddressPattern = 'prefix' | 'spaced' | 'split';

export interface SourceSpec {
  key: string;
  // Position in the registry. Unique across all specs, whole number 1 to 9999.
  order: number;
  // The one public or commercial building used to record and prove this city.
  testBuilding: { number: string; typedStreet: string; word: string; tail: string };
  name: string;
  publisherPage: string;
  dialect: 'arcgis' | 'socrata' | 'ckan';
  endpoint: string;
  // ckan only: the lead table, a lower-case UUID.
  resource?: string;
  // ckan only: the table that holds the address columns, joined to the lead table.
  addressTable?: { resource: string; key: string; leadKey: string };
  locality: { city?: string; state: string };
  addressField: string;
  addressPattern: AddressPattern;
  cityField?: string;
  zipField?: string;
  // Split pattern only: the column that holds the house number apart from the street.
  houseNumberField?: string;
  timeoutMs?: number;
  groupTimeoutMs?: number;
  exclude?: { field: string; value: string };
  asOf: AsOfSpec;
  wholeLine?: Part;
  utilitySide?: Side;
  homeSide?: Side;
}

export type NonAnswerState =
  | 'address-not-found'
  | 'more-than-one-address'
  | 'confirm-address'
  | 'no-exact-match'
  | 'could-not-confirm-unique-match'
  | 'source-unavailable';

// No variant has a class, so a failure cannot read as a result (C3). Only the
// more-than-one-address case carries data: the matched addresses the visitor can pick from.
// `choicesCut` is present and true only when the list was cut, never false.
export type NonAnswer =
  | { readonly state: 'more-than-one-address'; readonly choices: readonly string[]; readonly choicesCut?: true }
  | { readonly state: 'confirm-address'; readonly choices: readonly [string] }
  | { readonly state: Exclude<NonAnswerState, 'more-than-one-address' | 'confirm-address'> };

// raw is the Feed JSON value untouched. A null stays null.
export interface PartResult {
  field: string;
  role: 'official' | 'raise-only';
  raw: unknown;
  class: Class;
}

// parts are in spec order, official first.
export interface SideRecord {
  class: Class;
  parts: readonly PartResult[];
}

// 'not-published' means the city's spec declares no such side, which is different from an unknown value.
export type SideResult = SideRecord | 'not-published';

export interface ClassifiedRecord {
  overall: Class;
  base: Class;
  wholeLine: PartResult | 'not-published';
  utilitySide: SideResult;
  homeSide: SideResult;
}

// date is YYYY-MM-DD in UTC. It is never our fetch time (C5).
export type AsOf =
  | { date: string; basis: 'record date' | 'layer last edited' | 'dataset last updated' }
  | 'date not published'
  | 'date unavailable';

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;
  base: Class;
  wholeLine: PartResult | 'not-published';
  utilitySide: SideResult;
  homeSide: SideResult;
  recordCount: number;
  sourceName: string;
  sourceUrl: string;
  asOf: AsOf;
}

export type LookupResult = Answer | NonAnswer;

export interface Deps {
  fetch?: typeof fetch;
  now?: () => Date;
  randomInt?: (maxExclusive: number) => number;
  appToken?: string;
}

export interface GeocoderAddressComponents {
  zip?: unknown;
  streetName?: unknown;
  preQualifier?: unknown;
  preDirection?: unknown;
  preType?: unknown;
  city?: unknown;
  [key: string]: unknown;
}

export interface GeocoderMatch {
  matchedAddress: string;
  addressComponents: GeocoderAddressComponents;
}

export type CensusBasis = 'city class' | 'combined sides';

export interface Census {
  source: string;
  takenAt: string;
  version: string;
  basis: CensusBasis;
  total: number;
  counts: Record<Class, number>;
  rawCounts: Record<string, number>;
}
