import type {
  AddressOutcome,
  AddressStepOne,
  CountOutcome,
  FeedOutcome,
  GroupedRead,
  LayerDateOutcome,
  RowAtOutcome,
} from '../feed.js';
import { ROW_ID_PROPERTY } from '../feed.js';
import { quoteRowId } from '../quote.js';
import type { SourceSpec } from '../types.js';
import { BARE_STYLE, MATCH_ALL } from '../where.js';
import type { FilterStyle } from '../where.js';

// The system row id. It is the sort key and the handle for the second read.
const ROW_ID_FIELD = ':id';

export function filterStyle(_spec: SourceSpec): FilterStyle {
  return BARE_STYLE;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rowsOf(body: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(body)) return null;
  const out: Record<string, unknown>[] = [];
  for (const row of body) {
    if (!isObject(row)) return null;
    out.push(row);
  }
  return out;
}

function queryUrl(spec: SourceSpec, params: Record<string, string>): string {
  return `${spec.endpoint}?${new URLSearchParams(params).toString()}`;
}

// Socrata leaves a blank value out of the row. A declared key the row omits becomes null,
// which the classifier reads as unknown (C1). Undeclared keys are dropped (C27).
export function completeRow(raw: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) out[field] = Object.hasOwn(raw, field) ? raw[field] : null;
  return out;
}

// Socrata sends counts as text. Only plain base-10 whole numbers that fit exactly are accepted.
export function readTextCount(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (!/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

export function candidateUrl(spec: SourceSpec, where: string, fields: readonly string[], limit: number): string {
  return queryUrl(spec, {
    $select: [ROW_ID_FIELD, ...fields].join(','),
    $where: where,
    $limit: String(limit),
  });
}

export function readCandidates(body: unknown, fields: readonly string[], limit: number): FeedOutcome {
  const rows = rowsOf(body);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const withIds: Record<string, unknown>[] = [];
  for (const row of rows) {
    const id = row[ROW_ID_FIELD];
    if (typeof id !== 'string' || id === '') return { kind: 'failed', reason: 'bad-shape' };
    withIds.push({ ...completeRow(row, fields), [ROW_ID_PROPERTY]: id });
  }
  // A cut-short list could hide the exact home, so it is never treated as complete (C7, C21).
  if (rows.length >= limit) return { kind: 'incomplete' };
  return { kind: 'rows', rows: withIds };
}

// No $where: the census counts every row. The limit is one above the cap, so a list exactly
// cap long is complete and a longer one is visibly too long.
export function groupedUrl(spec: SourceSpec, fields: readonly string[], cap: number): string {
  const list = fields.join(',');
  return queryUrl(spec, {
    $select: `${list},count(*) as n`,
    $group: list,
    $order: list,
    $limit: String(cap + 1),
  });
}

export function readGroups(body: unknown, fields: readonly string[]): GroupedRead {
  const rows = rowsOf(body);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  return {
    kind: 'rows',
    rows: rows.map((row) => ({ ...completeRow(row, fields), n: readTextCount(row.n) })),
    serverCut: false,
  };
}

export function countUrl(spec: SourceSpec, where: string | undefined): string {
  const params: Record<string, string> = { $select: 'count(*) as n' };
  if (where !== undefined && where !== MATCH_ALL) params.$where = where;
  return queryUrl(spec, params);
}

export function readCount(body: unknown): CountOutcome {
  const rows = rowsOf(body);
  if (rows === null || rows.length !== 1) return { kind: 'failed', reason: 'bad-shape' };
  const row = rows[0];
  if (row === undefined || !Object.hasOwn(row, 'n')) return { kind: 'failed', reason: 'bad-shape' };
  const n = readTextCount(row.n);
  return n === null ? { kind: 'bad-count' } : { kind: 'count', count: n };
}

// Step one of the sample read. Only the row id is selected: at a deep offset that is several
// times faster than selecting the address, and the address is read in step two.
export function addressAtUrl(spec: SourceSpec, index: number, where: string): string {
  const params: Record<string, string> = { $select: ROW_ID_FIELD };
  if (where !== MATCH_ALL) params.$where = where;
  params.$order = ROW_ID_FIELD;
  params.$offset = String(index);
  params.$limit = '1';
  return queryUrl(spec, params);
}

// A row with no usable id cannot be fetched in step two, so it is unresolved and never a lookup.
export function readAddressAt(_spec: SourceSpec, body: unknown): AddressStepOne {
  const rows = rowsOf(body);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const row = rows[0];
  if (row === undefined) return { kind: 'none' };
  const id = row[ROW_ID_FIELD];
  const quoted = typeof id === 'string' ? quoteRowId(id) : null;
  return quoted === null ? { kind: 'unresolved' } : { kind: 'row-id', quoted };
}

// The id was checked by quoteRowId before it got here.
export function addressByIdUrl(spec: SourceSpec, quotedId: string): string {
  const select = spec.zipField === undefined ? spec.addressField : `${spec.addressField},${spec.zipField}`;
  return queryUrl(spec, { $select: select, $where: `${ROW_ID_FIELD} = ${quotedId}`, $limit: '1' });
}

// Anything but exactly one row means the row moved or the reply is odd, so it is unresolved.
export function readAddressById(spec: SourceSpec, body: unknown): AddressOutcome {
  const rows = rowsOf(body);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) return { kind: 'unresolved' };
  const address = row[spec.addressField];
  const zip = spec.zipField === undefined ? undefined : row[spec.zipField];
  return {
    kind: 'address',
    address: typeof address === 'string' ? address : null,
    zip: typeof zip === 'string' ? zip : null,
  };
}
export function rowAtUrl(spec: SourceSpec, position: number, where: string, fields: readonly string[]): string {
  const params: Record<string, string> = { $select: [ROW_ID_FIELD, ...fields].join(',') };
  if (where !== MATCH_ALL) params.$where = where;
  params.$order = ROW_ID_FIELD;
  params.$offset = String(position);
  params.$limit = '1';
  return queryUrl(spec, params);
}

// The id reaches the query only through quoteRowId (C20). Null means "make no request".
export function rowByIdUrl(spec: SourceSpec, rowId: string, fields: readonly string[]): string | null {
  const quoted = quoteRowId(rowId);
  if (quoted === null) return null;
  return queryUrl(spec, {
    $select: [ROW_ID_FIELD, ...fields].join(','),
    $where: `${ROW_ID_FIELD} = ${quoted}`,
    $limit: '1',
  });
}

// A row with no usable id cannot be compared by id, so it is unresolved and never a lookup.
export function readRowAt(body: unknown, fields: readonly string[]): RowAtOutcome {
  const rows = rowsOf(body);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const raw = rows[0];
  if (raw === undefined) return { kind: 'none' };
  const id = raw[ROW_ID_FIELD];
  if (typeof id !== 'string' || id === '') return { kind: 'unresolved' };
  return { kind: 'row', row: { ...completeRow(raw, fields), [ROW_ID_PROPERTY]: id } };
}

// The dataset id is the last path part of the endpoint, for example abcd-1234.json.
export function recordDateUrl(spec: SourceSpec): string {
  const id = new URL(spec.endpoint).pathname.split('/').pop()?.replace(/\.json$/, '') ?? '';
  return new URL(`/api/views/${id}.json`, spec.endpoint).toString();
}

export function readRecordDate(body: unknown): LayerDateOutcome {
  return { kind: 'value', value: isObject(body) ? body.rowsUpdatedAt : undefined };
}

// Same request as the record date read: the dataset's own metadata, on the spec's own host.
export function fieldListUrl(spec: SourceSpec): string {
  return recordDateUrl(spec);
}

// Shapes match FieldInfo and FieldListOutcome, which feed.ts defines.
type SocrataFieldList =
  | { kind: 'fields'; fields: { name: string; type: string }[] }
  | { kind: 'failed'; reason: 'bad-shape' };

// Above any real city's column count, so it bounds a reply without failing a real one (C21).
const FIELD_LIMIT = 2000;

// Any odd entry fails the whole list, so a partial list is never returned (C3).
export function readFieldList(_spec: SourceSpec, bodies: readonly unknown[]): SocrataFieldList {
  const failed: SocrataFieldList = { kind: 'failed', reason: 'bad-shape' };
  const body = bodies[0];
  if (bodies.length !== 1 || !isObject(body) || !Array.isArray(body.columns)) return failed;
  if (body.columns.length > FIELD_LIMIT) return failed;
  const fields: { name: string; type: string }[] = [];
  const seen = new Set<string>();
  for (const column of body.columns as unknown[]) {
    if (!isObject(column)) return failed;
    const { fieldName, dataTypeName } = column;
    if (typeof fieldName !== 'string' || typeof dataTypeName !== 'string') return failed;
    if (seen.has(fieldName)) return failed;
    seen.add(fieldName);
    fields.push({ name: fieldName, type: dataTypeName });
  }
  fields.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { kind: 'fields', fields };
}
