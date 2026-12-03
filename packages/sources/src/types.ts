import type { Deadline } from './deadline.js';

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
  // Census codes, compared as whole strings. placeGeoids and countyGeoids are the only ways a spec claims a point.
  locality: {
    city?: string;
    state: string;
    stateFips: string;
    placeGeoids?: readonly string[];
    countyGeoids?: readonly string[];
  };
  addressField: string;
  addressPattern: AddressPattern;
  cityField?: string;
  zipField?: string;
  // Split pattern only: the column that holds the house number apart from the street.
  houseNumberField?: string;
  // Split pattern only: optional columns for a house fraction ("1/2") and a unit.
  fractionField?: string;
  unitField?: string;
  // SHA-256 of the sorted field names, types and coded values this spec reads. A live mismatch is source-changed.
  fieldsHash: string;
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
  | 'source-unavailable'
  | 'source-changed'
  | 'not-covered'
  | 'could-not-confirm-utility';

// A water system named by EPA. It names a system and never selects a source (C43).
export interface WaterSystem {
  id: string;
  name: string;
}

// No variant has a class, so a failure cannot read as a result (C3). Only some cases carry data:
// the matched addresses the visitor can pick from, the water systems EPA names for an uncovered point,
// and the utilities that each answered when more than one claimed the point.
// `choicesCut` is present and true only when the list was cut, never false.
export type NonAnswer =
  | { readonly state: 'more-than-one-address'; readonly choices: readonly string[]; readonly choicesCut?: true }
  | { readonly state: 'confirm-address'; readonly choices: readonly [string] }
  | { readonly state: 'not-covered'; readonly waterSystems?: readonly WaterSystem[] }
  | {
      readonly state: 'could-not-confirm-utility';
      readonly utilities: readonly { name: string; publisherPage: string }[];
    }
  | {
      readonly state: Exclude<
        NonAnswerState,
        'more-than-one-address' | 'confirm-address' | 'not-covered' | 'could-not-confirm-utility'
      >;
    };

// raw is the Feed JSON value untouched. A null stays null.
export interface PartResult {
  field: string;
  role: 'official' | 'raise-only';
  raw: unknown;
  class: Class;
}

// parts are in spec order, official first.
export interface SideRecord {
  // null when the side has no official part. The raw values still show.
  class: Class | null;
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
  // Set by the combined lookup to the key of the one city spec that answered.
  source?: string;
}

export type LookupResult = Answer | NonAnswer;

export interface Deps {
  // One limit for a whole lookup. The caller creates it; no function here creates one.
  deadline?: Deadline;
  fetch?: typeof fetch;
  now?: () => Date;
  randomInt?: (maxExclusive: number) => number;
  appToken?: string;
  // Called once per outside request, before it is made. False means the request must not be sent.
  beforeRequest?(label: string): Promise<boolean>;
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

// null on a GeocoderMatch when Census did not return exactly one valid state and county.
export interface GeoCodes {
  stateFips: string;
  countyGeoid: string;
  placeGeoid: string | null;
}

export interface Point {
  lon: number;
  lat: number;
}

export interface GeocoderMatch {
  matchedAddress: string;
  addressComponents: GeocoderAddressComponents;
  geo: GeoCodes | null;
  point: Point | null;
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
