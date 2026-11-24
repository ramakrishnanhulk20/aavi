import type {
  AddressOutcome,
  CountOutcome,
  FeedOutcome,
  GroupedRead,
  LayerDateOutcome,
} from '../feed.js';
import type { SourceSpec } from '../types.js';
import { BARE_STYLE, MATCH_ALL } from '../where.js';
import type { FilterStyle } from '../where.js';

// Rows are ordered by it so "the first candidate in Feed order" is the same row on every run.
export const OBJECT_ID_FIELD = 'OBJECTID';

export function filterStyle(_spec: SourceSpec): FilterStyle {
  return BARE_STYLE;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function queryUrl(spec: SourceSpec, params: Record<string, string>): string {
  return `${spec.endpoint}/query?${new URLSearchParams(params).toString()}`;
}

// ArcGIS reports many failures as HTTP 200 with an error object, so this is checked first.
function hasErrorObject(body: Record<string, unknown>): boolean {
  return 'error' in body && body.error !== undefined && body.error !== null;
}

function attributesOf(features: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(features)) return null;
  const out: Record<string, unknown>[] = [];
  for (const feature of features) {
    if (!isObject(feature) || !isObject(feature.attributes)) return null;
    out.push(feature.attributes);
  }
  return out;
}

export function candidateUrl(spec: SourceSpec, where: string, fields: readonly string[], limit: number): string {
  return queryUrl(spec, {
    f: 'json',
    where,
    // Only the fields the answer reads, so no other column ever arrives (C27).
    outFields: fields.join(','),
    returnGeometry: 'false',
    orderByFields: OBJECT_ID_FIELD,
    resultRecordCount: String(limit),
  });
}

export function readCandidates(body: unknown, _fields: readonly string[], limit: number): FeedOutcome {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  // A cut-short list could hide the exact home, so it is never treated as complete (C7, C21).
  if (body.exceededTransferLimit === true || rows.length >= limit) return { kind: 'incomplete' };
  return { kind: 'rows', rows };
}

// One statistics query: a count of OBJECTID per distinct combination of the given fields.
// No resultRecordCount is sent, because it would cap the groups without saying so.
export function groupedUrl(spec: SourceSpec, fields: readonly string[], _cap: number): string {
  return queryUrl(spec, {
    f: 'json',
    where: MATCH_ALL,
    returnGeometry: 'false',
    groupByFieldsForStatistics: fields.join(','),
    outStatistics: JSON.stringify([
      { statisticType: 'count', onStatisticField: OBJECT_ID_FIELD, outStatisticFieldName: 'n' },
    ]),
  });
}

export function readGroups(body: unknown, _fields: readonly string[]): GroupedRead {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  return { kind: 'rows', rows, serverCut: body.exceededTransferLimit === true };
}

export function countUrl(spec: SourceSpec, where: string | undefined): string {
  return queryUrl(spec, {
    f: 'json',
    where: where ?? MATCH_ALL,
    returnCountOnly: 'true',
  });
}

export function readCount(body: unknown): CountOutcome {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const count = body.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return { kind: 'bad-count' };
  return { kind: 'count', count };
}

export function addressAtUrl(spec: SourceSpec, index: number, where: string): string {
  return queryUrl(spec, {
    f: 'json',
    where,
    outFields: spec.addressField,
    returnGeometry: 'false',
    orderByFields: OBJECT_ID_FIELD,
    resultOffset: String(index),
    resultRecordCount: '1',
  });
}

// exceededTransferLimit is ignored on purpose: with a record count of 1 the server may set it,
// and it does not make the row wrong.
export function readAddressAt(spec: SourceSpec, body: unknown): AddressOutcome {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const row = rows[0];
  if (row === undefined) return { kind: 'none' };
  const address = row[spec.addressField];
  return { kind: 'address', address: typeof address === 'string' ? address : null, zip: null };
}

export function recordDateUrl(spec: SourceSpec): string {
  return `${spec.endpoint}?f=json`;
}

// A body without editingInfo gives an undefined value, which the caller reads as no date.
export function readRecordDate(body: unknown): LayerDateOutcome {
  if (!isObject(body)) return { kind: 'value', value: undefined };
  if (hasErrorObject(body)) return { kind: 'error' };
  const info = body.editingInfo;
  return { kind: 'value', value: isObject(info) ? info.dataLastEditDate : undefined };
}
