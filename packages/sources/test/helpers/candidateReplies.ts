// Scripted candidate replies in each dialect's real shape, with the id column the matcher reads.
// Does not cover the grouped, count, range or sample requests, and builds no reply with an error object.
import { sameLine } from '../../src/address.js';
import { createFakeFetch, type FakeFetch, type Scripted } from './fakeFetch.js';

export type Dialect = 'arcgis' | 'socrata' | 'ckan';

export type BadId = 'missing' | 'negative' | 'fractional' | 'empty-text';

type Fields = Record<string, unknown>;

/** A well-formed id for the row at `index`, in the form the dialect's real reply carries. */
export function wellFormedId(dialect: Dialect, index: number): number | string {
  return dialect === 'socrata' ? `row-${index.toString(36).padStart(4, '0')}.0000~0000` : index + 1;
}

const BAD_VALUES: Record<Exclude<BadId, 'missing'>, number | string> = {
  negative: -1,
  fractional: 1.5,
  'empty-text': '',
};

/** The reply for the given rows. `idFor` returns the id value, or undefined to leave the column out. */
function build(dialect: Dialect, rows: readonly Fields[], idFor: (index: number) => unknown): Scripted {
  const withId = (row: Fields, index: number, column: string): Fields => {
    const id = idFor(index);
    return id === undefined ? { ...row } : { ...row, [column]: id };
  };
  switch (dialect) {
    case 'arcgis':
      return { json: { features: rows.map((row, i) => ({ attributes: withId(row, i, 'OBJECTID') })) } };
    case 'socrata':
      return { json: rows.map((row, i) => withId(row, i, ':id')) };
    case 'ckan':
      return { json: { success: true, result: { records: rows.map((row, i) => withId(row, i, '_id')) } } };
  }
}

export const arcgisCandidateReply = (rows: readonly Fields[]): Scripted =>
  build('arcgis', rows, (i) => wellFormedId('arcgis', i));

export const socrataCandidateReply = (rows: readonly Fields[]): Scripted =>
  build('socrata', rows, (i) => wellFormedId('socrata', i));

export const ckanCandidateReply = (rows: readonly Fields[]): Scripted =>
  build('ckan', rows, (i) => wellFormedId('ckan', i));

export const candidateReply = (dialect: Dialect, rows: readonly Fields[]): Scripted =>
  build(dialect, rows, (i) => wellFormedId(dialect, i));

/** The same rows, but every row carries the given kind of bad id. */
export const badIdReply = (dialect: Dialect, rows: readonly Fields[], kind: BadId): Scripted =>
  build(dialect, rows, () => (kind === 'missing' ? undefined : BAD_VALUES[kind]));

export const missingIdReply = (dialect: Dialect, rows: readonly Fields[]): Scripted =>
  badIdReply(dialect, rows, 'missing');

export const negativeIdReply = (dialect: Dialect, rows: readonly Fields[]): Scripted =>
  badIdReply(dialect, rows, 'negative');

export const fractionalIdReply = (dialect: Dialect, rows: readonly Fields[]): Scripted =>
  badIdReply(dialect, rows, 'fractional');

export const emptyTextIdReply = (dialect: Dialect, rows: readonly Fields[]): Scripted =>
  badIdReply(dialect, rows, 'empty-text');

export type RowByIdState = 'present' | 'absent' | 'failing';

/** How a read by Row_Id fails when the state is `failing`. */
export type RowByIdFault = 'server-error' | 'malformed-json' | 'timeout' | 'oversize-body';

/**
 * The reply to a read of one row by its own Row_Id.
 * `present`: one row whose id column holds `rowId`. `absent`: a well-formed reply with no rows.
 * `failing`: a fault the reader turns into a named failure.
 * ArcGIS and CKAN ids are whole numbers, so `rowId` must be digits for those two when the row is present.
 */
export function rowByIdReply(
  dialect: Dialect,
  rowId: string,
  state: RowByIdState,
  row: Fields = {},
  fault: RowByIdFault = 'server-error',
): Scripted {
  if (state === 'failing') return { fault };
  if (state === 'absent') return build(dialect, [], () => undefined);
  const id = dialect === 'socrata' ? rowId : Number(rowId);
  return build(dialect, [row], () => id);
}

const GEOCODER_HOST = 'geocoding.geo.census.gov';

export interface SameLineLookup {
  /** What the visitor types. It differs from `matched` in case, commas and spacing only. */
  typed: string;
  /** The Geocoder's matchedAddress for it. */
  matched: string;
  fake: FakeFetch;
}

/**
 * A scripted lookup whose typed text and Geocoder line are equal under `sameLine`.
 * The Geocoder host answers with one match for every query, and any other host gets the candidate rows.
 * The address is built from parts here and never held as one string in a file.
 */
export function sameLineLookup(
  dialect: Dialect,
  rows: readonly Fields[],
  parts: { number: number; street: string; type: string; town?: string; zip?: string } = {
    number: 100,
    street: 'MTESTSTREET',
    type: 'ST',
  },
): SameLineLookup {
  const town = parts.town ?? 'MARTOWN';
  const zip = parts.zip ?? '00000';
  const matched = `${parts.number} ${parts.street} ${parts.type}, ${town}, TS, ${zip}`.toUpperCase();
  const typed = `${parts.number} ${parts.street} ${parts.type}, ${town}, TS ${zip}`.toLowerCase();
  if (!sameLine(typed, matched)) throw new Error('sameLineLookup: parts do not fold to one line');
  const geocoderBody = {
    result: {
      addressMatches: [
        { matchedAddress: matched, addressComponents: { streetName: parts.street.toUpperCase(), zip } },
      ],
    },
  };
  const fake = createFakeFetch((url) =>
    url.hostname === GEOCODER_HOST ? { json: geocoderBody } : candidateReply(dialect, rows),
  );
  return { typed, matched, fake };
}
