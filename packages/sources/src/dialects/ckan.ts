import { rowAddress } from '../address.js';
import type {
  AddressStepOne,
  CountOutcome,
  FeedOutcome,
  GroupedRead,
  LayerDateOutcome,
  RangeOutcome,
  RowAtOutcome,
} from '../feed.js';
import { ROW_ID_PROPERTY } from '../feed.js';
import { tableOfField } from '../parts.js';
import type { FieldTable } from '../parts.js';
import type { SourceSpec } from '../types.js';
import { MATCH_ALL } from '../where.js';
import type { FilterStyle } from '../where.js';

// Every request is one SELECT sent as the single sql parameter, so the text is always encoded
// and cannot add a parameter (C20). Identifiers are plain names and lower-case UUIDs, checked by
// the spec validator, so no double quote can reach them.

const ROW_ID_COLUMN = '_id';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function leadColumn(field: string): string {
  return `l."${field}"`;
}

function addressColumn(field: string): string {
  return `a."${field}"`;
}

// The name a field has in this dialect's field list. With a second table, the address, house number,
// ZIP, town and join key columns live in it ("a."), and every other field is the lead table's ("l.").
// Without a second table the list holds plain names.
// The caller names the table when it knows it, as a covered name does. Without one, the table is found from the name.
export function fieldListPrefix(spec: SourceSpec, field: string, table?: FieldTable): string {
  if (spec.addressTable === undefined) return field;
  const named = table ?? (field === spec.addressTable.key ? 'address' : tableOfField(spec, field));
  return named === 'address' ? `a.${field}` : `l.${field}`;
}

// A query column. The join key is named only in the join clause, so it is not an address column here.
function column(spec: SourceSpec, field: string): string {
  return tableOfField(spec, field) === 'address' ? addressColumn(field) : leadColumn(field);
}

function from(spec: SourceSpec, joined: boolean): string {
  const lead = `"${spec.resource ?? ''}" l`;
  if (joined && spec.addressTable !== undefined) {
    const t = spec.addressTable;
    return `FROM "${t.resource}" a JOIN ${lead} ON ${leadColumn(t.leadKey)} = ${addressColumn(t.key)}`;
  }
  return `FROM ${lead}`;
}

function sqlUrl(spec: SourceSpec, sql: string): string {
  const url = new URL(spec.endpoint);
  url.search = new URLSearchParams({ sql }).toString();
  return url.toString();
}

// quoteLiteral already refuses a semicolon and an asterisk, so two hyphens are the only way
// left to start a SQL comment.
export function filterStyle(spec: SourceSpec): FilterStyle {
  return {
    column: (field) => column(spec, field),
    accepts: (quoted) => !quoted.includes('--'),
  };
}

function recordsOf(body: unknown): Record<string, unknown>[] | null {
  if (!isObject(body) || body.success !== true) return null;
  const result = body.result;
  if (!isObject(result) || !Array.isArray(result.records)) return null;
  const out: Record<string, unknown>[] = [];
  for (const record of result.records as unknown[]) {
    if (!isObject(record)) return null;
    out.push(record);
  }
  return out;
}

// A declared key the row omits becomes null, which the classifier reads as unknown (C1).
// Undeclared keys are dropped (C27).
export function completeRow(raw: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) out[field] = Object.hasOwn(raw, field) ? raw[field] : null;
  return out;
}

// CKAN sends counts as JSON numbers. -0 is refused because its text key would merge with a real 0.
export function readWholeNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) return null;
  return value;
}

export function candidateUrl(spec: SourceSpec, where: string, fields: readonly string[], limit: number): string {
  // Always the lead table's own _id, even when an address table is joined.
  const list = [...fields.map((f) => column(spec, f)), `l."${ROW_ID_COLUMN}" AS ${ROW_ID_COLUMN}`].join(', ');
  return sqlUrl(spec, `SELECT ${list} ${from(spec, true)} WHERE ${where} LIMIT ${limit}`);
}

export function readCandidates(body: unknown, fields: readonly string[], limit: number): FeedOutcome {
  const records = recordsOf(body);
  if (records === null) return { kind: 'failed', reason: 'bad-shape' };
  const rows: Record<string, unknown>[] = [];
  for (const record of records) {
    const id = readWholeNumber(record[ROW_ID_COLUMN]);
    if (id === null) return { kind: 'failed', reason: 'bad-shape' };
    rows.push({ ...completeRow(record, fields), [ROW_ID_PROPERTY]: String(id) });
  }
  // A cut-short list could hide the exact home, so it is never treated as complete (C7, C21).
  if (records.length >= limit) return { kind: 'incomplete' };
  return { kind: 'rows', rows };
}

// The counts are the lead table's own, so the grouped query never joins. The limit is one above
// the cap, so a list exactly cap long is complete and a longer one is visibly too long.
export function groupedUrl(spec: SourceSpec, fields: readonly string[], cap: number): string {
  const list = fields.map(leadColumn).join(', ');
  return sqlUrl(spec, `SELECT ${list}, count(*) AS n ${from(spec, false)} GROUP BY ${list} ORDER BY ${list} LIMIT ${cap + 1}`);
}

export function readGroups(body: unknown, fields: readonly string[]): GroupedRead {
  const records = recordsOf(body);
  if (records === null) return { kind: 'failed', reason: 'bad-shape' };
  return {
    kind: 'rows',
    rows: records.map((r) => ({ ...completeRow(r, fields), n: readWholeNumber(r.n) })),
    serverCut: false,
  };
}

export function countUrl(spec: SourceSpec, where: string | undefined): string {
  if (where === undefined || where === MATCH_ALL) {
    return sqlUrl(spec, `SELECT count(*) AS n ${from(spec, false)}`);
  }
  return sqlUrl(spec, `SELECT count(*) AS n ${from(spec, true)} WHERE ${where}`);
}

export function readCount(body: unknown): CountOutcome {
  const records = recordsOf(body);
  const row = records?.[0];
  if (records === null || records.length !== 1 || row === undefined || !Object.hasOwn(row, 'n')) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  const n = readWholeNumber(row.n);
  return n === null ? { kind: 'bad-count' } : { kind: 'count', count: n };
}

// The lowest and highest row id. A join has no stable row position, so the sample draws ids.
export function rangeUrl(spec: SourceSpec): string {
  const id = leadColumn(ROW_ID_COLUMN);
  return sqlUrl(spec, `SELECT min(${id}) AS lo, max(${id}) AS hi ${from(spec, false)}`);
}

export function readRange(body: unknown): RangeOutcome {
  const records = recordsOf(body);
  const row = records?.[0];
  if (records === null || records.length !== 1 || row === undefined) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  const lo = readWholeNumber(row.lo);
  const hi = readWholeNumber(row.hi);
  if (lo === null || hi === null || lo > hi) return { kind: 'bad-range' };
  return { kind: 'range', lo, hi };
}

// The id is a Sample_Id that feed.ts checked as a whole number inside the measured range.
export function addressAtUrl(spec: SourceSpec, id: number, where: string): string {
  const names = [spec.addressField];
  if (spec.houseNumberField !== undefined) names.push(spec.houseNumberField);
  if (spec.fractionField !== undefined) names.push(spec.fractionField);
  if (spec.unitField !== undefined) names.push(spec.unitField);
  if (spec.zipField !== undefined) names.push(spec.zipField);
  const list = names.map((f) => column(spec, f)).join(', ');
  const filter = where === MATCH_ALL ? '' : ` AND ${where}`;
  return sqlUrl(spec, `SELECT ${list} ${from(spec, true)} WHERE ${leadColumn(ROW_ID_COLUMN)} = ${id}${filter} LIMIT 1`);
}

// An id gap is expected in the table, so a missing record or an unusable address is unresolved.
export function readAddressAt(spec: SourceSpec, body: unknown): AddressStepOne {
  const records = recordsOf(body);
  if (records === null) return { kind: 'failed', reason: 'bad-shape' };
  const row = records[0];
  if (row === undefined) return { kind: 'unresolved' };
  const address = rowAddress(spec, row);
  if (address === null) return { kind: 'unresolved' };
  const zip = spec.zipField === undefined ? undefined : row[spec.zipField];
  return { kind: 'address', address, zip: typeof zip === 'string' ? zip : null };
}

// The position is a Sample_Id that feed.ts checked as a whole number inside the measured range.
export function rowAtUrl(spec: SourceSpec, position: number, where: string, fields: readonly string[]): string {
  const list = [...fields.map((f) => column(spec, f)), `l."${ROW_ID_COLUMN}" AS ${ROW_ID_COLUMN}`].join(', ');
  const filter = where === MATCH_ALL ? '' : ` AND ${where}`;
  return sqlUrl(
    spec,
    `SELECT ${list} ${from(spec, true)} WHERE ${leadColumn(ROW_ID_COLUMN)} = ${position}${filter} LIMIT 1`,
  );
}

// The id is written only after it is proved to be plain base-10 digits that fit exactly (C20).
// Null means "make no request".
export function rowByIdUrl(spec: SourceSpec, rowId: string, fields: readonly string[]): string | null {
  if (!/^(0|[1-9][0-9]*)$/.test(rowId) || !Number.isSafeInteger(Number(rowId))) return null;
  const list = [...fields.map((f) => column(spec, f)), `l."${ROW_ID_COLUMN}" AS ${ROW_ID_COLUMN}`].join(', ');
  return sqlUrl(spec, `SELECT ${list} ${from(spec, true)} WHERE ${leadColumn(ROW_ID_COLUMN)} = ${rowId} LIMIT 1`);
}

// An id gap is expected in the table, so a missing record is unresolved.
export function readRowAt(body: unknown, fields: readonly string[]): RowAtOutcome {
  const records = recordsOf(body);
  if (records === null) return { kind: 'failed', reason: 'bad-shape' };
  const raw = records[0];
  if (raw === undefined) return { kind: 'unresolved' };
  const id = readWholeNumber(raw[ROW_ID_COLUMN]);
  if (id === null) return { kind: 'failed', reason: 'bad-shape' };
  return { kind: 'row', row: { ...completeRow(raw, fields), [ROW_ID_PROPERTY]: String(id) } };
}

export function recordDateUrl(spec: SourceSpec): string {
  const url = new URL(spec.endpoint);
  url.pathname = '/api/3/action/resource_show';
  url.search = new URLSearchParams({ id: spec.resource ?? '' }).toString();
  return url.toString();
}

// limit=0 asks for the column list and no rows. The lead table comes first, then the address table.
export function fieldListUrl(spec: SourceSpec): string[] {
  const one = (resource: string): string => {
    const url = new URL(spec.endpoint);
    url.pathname = '/api/3/action/datastore_search';
    url.search = new URLSearchParams({ resource_id: resource, limit: '0' }).toString();
    return url.toString();
  };
  const urls = [one(spec.resource ?? '')];
  if (spec.addressTable !== undefined) urls.push(one(spec.addressTable.resource));
  return urls;
}

type FieldEntry = { name: string; type: string };
type FieldListRead = { kind: 'fields'; fields: FieldEntry[] } | { kind: 'failed'; reason: 'bad-shape' };

function fieldsOf(body: unknown, prefix: string): FieldEntry[] | null {
  if (!isObject(body) || body.success !== true || !isObject(body.result)) return null;
  const list = body.result.fields;
  if (!Array.isArray(list)) return null;
  const out: FieldEntry[] = [];
  for (const entry of list as unknown[]) {
    if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.type !== 'string') return null;
    out.push({ name: `${prefix}${entry.id}`, type: entry.type });
  }
  return out;
}

// The duplicate check, sort and cap are shared and done in feed.ts.
export function readFieldList(spec: SourceSpec, bodies: readonly unknown[]): FieldListRead {
  const joined = spec.addressTable !== undefined;
  if (bodies.length !== (joined ? 2 : 1)) return { kind: 'failed', reason: 'bad-shape' };
  const fields: FieldEntry[] = [];
  for (const [index, body] of bodies.entries()) {
    const prefix = joined ? (index === 0 ? 'l.' : 'a.') : '';
    const read = fieldsOf(body, prefix);
    if (read === null) return { kind: 'failed', reason: 'bad-shape' };
    fields.push(...read);
  }
  return { kind: 'fields', fields };
}

export function readRecordDate(body: unknown): LayerDateOutcome {
  if (!isObject(body) || body.success !== true || !isObject(body.result)) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  return { kind: 'value', value: body.result.last_modified };
}
