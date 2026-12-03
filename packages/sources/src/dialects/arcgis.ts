import type {
  AddressOutcome,
  CountOutcome,
  FeedOutcome,
  GroupedRead,
  LayerDateOutcome,
  RowAtOutcome,
} from '../feed.js';
import { ROW_ID_PROPERTY } from '../feed.js';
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
    outFields: [...new Set([...fields, OBJECT_ID_FIELD])].join(','),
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
  // A row with no usable id fails the whole reply, never just that row.
  const withIds: Record<string, unknown>[] = [];
  for (const row of rows) {
    const id = row[OBJECT_ID_FIELD];
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || Object.is(id, -0)) {
      return { kind: 'failed', reason: 'bad-shape' };
    }
    withIds.push({ ...row, [ROW_ID_PROPERTY]: String(id) });
  }
  // A cut-short list could hide the exact home, so it is never treated as complete (C7, C21).
  if (body.exceededTransferLimit === true || rows.length >= limit) return { kind: 'incomplete' };
  return { kind: 'rows', rows: withIds };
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

export function rowAtUrl(spec: SourceSpec, position: number, where: string, fields: readonly string[]): string {
  return queryUrl(spec, {
    f: 'json',
    where,
    outFields: [...new Set([...fields, OBJECT_ID_FIELD])].join(','),
    returnGeometry: 'false',
    orderByFields: OBJECT_ID_FIELD,
    resultOffset: String(position),
    resultRecordCount: '1',
  });
}

// The id is written only after it is proved to be plain base-10 digits that fit exactly, so no other
// character can reach the where clause (C20). Null means "make no request".
export function rowByIdUrl(spec: SourceSpec, rowId: string, fields: readonly string[]): string | null {
  if (!/^(0|[1-9][0-9]*)$/.test(rowId) || !Number.isSafeInteger(Number(rowId))) return null;
  return queryUrl(spec, {
    f: 'json',
    where: `${OBJECT_ID_FIELD} = ${rowId}`,
    outFields: [...new Set([...fields, OBJECT_ID_FIELD])].join(','),
    returnGeometry: 'false',
    resultRecordCount: '1',
  });
}

// A row with no usable id fails the reply, because the matcher compares rows by that id.
export function readRowAt(body: unknown, fields: readonly string[]): RowAtOutcome {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const raw = rows[0];
  if (raw === undefined) return { kind: 'none' };
  const id = raw[OBJECT_ID_FIELD];
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || Object.is(id, -0)) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  const row: Record<string, unknown> = {};
  for (const field of fields) row[field] = Object.hasOwn(raw, field) ? raw[field] : null;
  row[ROW_ID_PROPERTY] = String(id);
  return { kind: 'row', row };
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

// Local shapes, compatible with the FieldInfo and FieldListOutcome that feed.ts will define.
interface CodedValue {
  code: string;
  label: string;
}

interface LayerFieldInfo {
  name: string;
  type: string;
  codes?: readonly CodedValue[];
}

function byCodePoint(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = (x[i] as string).codePointAt(0)! - (y[i] as string).codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

// Only a coded-value domain gives codes. A range domain, a null domain or a malformed one gives none.
// A value with no text label reads as an empty label.
function codesOf(domain: unknown): CodedValue[] | undefined {
  if (!isObject(domain) || domain.type !== 'codedValue' || !Array.isArray(domain.codedValues)) return undefined;
  const byCode = new Map<string, CodedValue>();
  for (const value of domain.codedValues) {
    if (!isObject(value)) return undefined;
    const code = value.code;
    if (typeof code !== 'string' && typeof code !== 'number') return undefined;
    const key = String(code);
    if (!byCode.has(key)) byCode.set(key, { code: key, label: typeof value.name === 'string' ? value.name : '' });
  }
  return [...byCode.values()].sort((a, b) => byCodePoint(a.code, b.code) || byCodePoint(a.label, b.label));
}

type LayerFieldListOutcome =
  | { kind: 'fields'; fields: readonly LayerFieldInfo[] }
  | { kind: 'failed'; reason: 'bad-shape' };

export function fieldListUrl(spec: SourceSpec): string {
  return `${spec.endpoint}?f=json`;
}

// Order, duplicates and the size cap are checked once by the caller, not here.
// An error object has no fields list, so it falls out as bad-shape like any other unreadable reply.
export function readFieldList(_spec: SourceSpec, bodies: readonly unknown[]): LayerFieldListOutcome {
  const body = bodies[0];
  if (bodies.length !== 1 || !isObject(body) || !Array.isArray(body.fields)) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  const fields: LayerFieldInfo[] = [];
  for (const entry of body.fields) {
    if (!isObject(entry) || typeof entry.name !== 'string' || typeof entry.type !== 'string') {
      return { kind: 'failed', reason: 'bad-shape' };
    }
    const codes = codesOf(entry.domain);
    fields.push(codes === undefined ? { name: entry.name, type: entry.type } : { name: entry.name, type: entry.type, codes });
  }
  return { kind: 'fields', fields };
}
