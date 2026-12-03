import { SEVERITY_ORDER } from './classify.js';
import { MAX_FIELD_COUNT } from './feed.js';
import { specs } from './specs.js';
import type { CensusBasis, Class } from './types.js';

// The one definition of a census row, shared by the site and the Crew App's push (C8, C48).
// Refusals are fixed codes. Line content never appears in one, because a line may reach a log (C46).
export type RowReason =
  | 'unknown-source'
  | 'bad-count'
  | 'bad-version'
  | 'bad-basis'
  | 'bad-time'
  | 'bad-hash'
  | 'bad-shape'
  | 'too-long'
  | 'extra-key';

export const CENSUS_FAILURES = [
  'feed-error',
  'bad-json',
  'transport-limit',
  'bad-count',
  'no-version',
  'bad-spec',
  'too-many-groups',
] as const;

export type CensusFailure = (typeof CENSUS_FAILURES)[number];
export type CensusStatus = 'ok' | CensusFailure;
export type FieldsStatus = 'ok' | 'field-list-failed';

export interface CensusDayRow {
  readonly kind: 'census';
  readonly source: string;
  readonly day: string;
  readonly takenAt: string;
  readonly status: CensusStatus;
  readonly version: string | null;
  readonly basis: CensusBasis | null;
  readonly total: number | null;
  readonly counts: Readonly<Record<Class, number>> | null;
}

export interface FieldsDayRow {
  readonly kind: 'fields';
  readonly source: string;
  readonly day: string;
  readonly takenAt: string;
  readonly status: FieldsStatus;
  readonly fieldCount: number | null;
  readonly fieldsHash: string | null;
}

export const CENSUS_TABLE = {
  name: 'census_days',
  columns: [
    'source',
    'day',
    'taken_at',
    'status',
    'version',
    'basis',
    'total',
    'lead',
    'grr',
    'unknown',
    'non_lead',
  ],
} as const;

export const FIELDS_TABLE = {
  name: 'field_days',
  columns: ['source', 'day', 'taken_at', 'status', 'field_count', 'fields_hash'],
} as const;

// Count columns in the same order as SEVERITY_ORDER, so no class name is written here.
const COUNT_COLUMNS = CENSUS_TABLE.columns.slice(7);

// Above any real line (a census line carries one entry per distinct raw value), below anything that could strain a reader.
const MAX_LINE_CHARS = 500_000;

// Before this date no census could have been taken, so an earlier stamp is forged or broken (C48).
const EARLIEST_MS = Date.parse('2026-11-17T00:00:00.000Z');
const FUTURE_SLACK_MS = 10 * 60 * 1000;

const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const HASH = /^[0-9a-f]{64}$/;
const ISO_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BASES: readonly string[] = ['city class', 'combined sides'];
const SUCCESS_KEYS = ['source', 'takenAt', 'version', 'basis', 'total', 'counts', 'rawCounts'];
const CENSUS_FAILURE_KEYS = ['source', 'takenAt', 'failure'];
const FIELDS_SUCCESS_KEYS = ['source', 'takenAt', 'fields', 'hash'];
const STORED_CENSUS_KEYS: readonly string[] = CENSUS_TABLE.columns;
const STORED_FIELDS_KEYS: readonly string[] = FIELDS_TABLE.columns;
const LEGACY_VERSION = '0.1.0';

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function get(bag: Bag, key: string): unknown {
  return Object.hasOwn(bag, key) ? bag[key] : undefined;
}

// Keys beyond the allowed set are refused first, so a forged extra key is never read.
function keyProblem(bag: Bag, allowed: readonly string[], required: readonly string[]): RowReason | null {
  const keys = Object.keys(bag);
  if (keys.some((k) => !allowed.includes(k))) return 'extra-key';
  if (required.some((k) => !Object.hasOwn(bag, k))) return 'bad-shape';
  return null;
}

function wholeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// A database driver may return a whole-number column as text.
function storedCount(value: unknown): number | null {
  if (typeof value === 'string' && /^(0|[1-9][0-9]{0,15})$/.test(value)) return wholeCount(Number(value));
  return wholeCount(value);
}

function isRegistered(source: unknown): source is string {
  return typeof source === 'string' && specs.has(source);
}

function stampMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value !== 'string' || value.length > 40 || !ISO_STAMP.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function inWindow(ms: number, now: number): boolean {
  // The same three rules as check_row_time in apps/web/db/schema.sql. The day rule refuses a
  // stamp just after midnight UTC even when it is inside the slack.
  return ms >= EARLIEST_MS && ms <= now + FUTURE_SLACK_MS && dayOf(ms) <= dayOf(now);
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function countsFrom(
  read: (key: string) => unknown,
  columns: readonly string[],
  total: unknown,
  parse: (v: unknown) => number | null,
): { total: number; counts: Record<Class, number> } | null {
  const whole = parse(total);
  if (whole === null) return null;
  const counts = {} as Record<Class, number>;
  let sum = 0;
  for (let i = 0; i < SEVERITY_ORDER.length; i++) {
    const n = parse(read(columns[i] as string));
    if (n === null) return null;
    counts[SEVERITY_ORDER[i] as Class] = n;
    sum += n;
  }
  if (!Number.isSafeInteger(sum) || sum !== whole) return null;
  return { total: whole, counts };
}

function parseJsonObject(text: string): Bag | RowReason {
  if (typeof text !== 'string') return 'bad-shape';
  if (text.length > MAX_LINE_CHARS) return 'too-long';
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'bad-shape';
  }
  return isBag(value) ? value : 'bad-shape';
}

function isCensusFailure(value: unknown): value is CensusFailure {
  return typeof value === 'string' && (CENSUS_FAILURES as readonly string[]).includes(value);
}

export function parseCensusLine(text: string, now: number = Date.now()): CensusDayRow | RowReason {
  const bag = parseJsonObject(text);
  if (typeof bag === 'string') return bag;

  if (Object.hasOwn(bag, 'failure')) {
    const problem = keyProblem(bag, CENSUS_FAILURE_KEYS, CENSUS_FAILURE_KEYS);
    if (problem) return problem;
    const source = get(bag, 'source');
    if (!isRegistered(source)) return 'unknown-source';
    const ms = stampMs(get(bag, 'takenAt'));
    if (ms === null || !inWindow(ms, now)) return 'bad-time';
    const failure = get(bag, 'failure');
    if (!isCensusFailure(failure)) return 'bad-shape';
    return {
      kind: 'census',
      source,
      day: dayOf(ms),
      takenAt: new Date(ms).toISOString(),
      status: failure,
      version: null,
      basis: null,
      total: null,
      counts: null,
    };
  }

  const hasBasis = Object.hasOwn(bag, 'basis');
  const problem = keyProblem(
    bag,
    SUCCESS_KEYS,
    SUCCESS_KEYS.filter((k) => k !== 'basis'),
  );
  if (problem) return problem;
  const source = get(bag, 'source');
  if (!isRegistered(source)) return 'unknown-source';
  const ms = stampMs(get(bag, 'takenAt'));
  if (ms === null || !inWindow(ms, now)) return 'bad-time';
  const version = get(bag, 'version');
  if (typeof version !== 'string' || !VERSION.test(version)) return 'bad-version';
  const basis = hasBasis ? get(bag, 'basis') : null;
  if (hasBasis) {
    if (typeof basis !== 'string' || !BASES.includes(basis)) return 'bad-basis';
  } else if (version !== LEGACY_VERSION) {
    return 'bad-shape';
  }
  const countBag = get(bag, 'counts');
  if (!isBag(countBag)) return 'bad-shape';
  const countKeys = Object.keys(countBag);
  if (countKeys.length !== SEVERITY_ORDER.length || !SEVERITY_ORDER.every((k) => Object.hasOwn(countBag, k))) {
    return 'bad-shape';
  }
  if (!isBag(get(bag, 'rawCounts'))) return 'bad-shape';
  const read = countsFrom((k) => get(countBag, k), SEVERITY_ORDER, get(bag, 'total'), wholeCount);
  if (!read) return 'bad-count';
  return {
    kind: 'census',
    source,
    day: dayOf(ms),
    takenAt: new Date(ms).toISOString(),
    status: 'ok',
    version,
    basis: hasBasis ? (basis as CensusBasis) : null,
    total: read.total,
    counts: read.counts,
  };
}

function fieldEntriesOk(fields: unknown): fields is Bag[] {
  if (!Array.isArray(fields)) return false;
  if (fields.length < 1 || fields.length > MAX_FIELD_COUNT) return false;
  return fields.every((f) => {
    if (!isBag(f)) return false;
    if (typeof get(f, 'name') !== 'string' || typeof get(f, 'type') !== 'string') return false;
    const size = Object.keys(f).length;
    if (size === 2) return true;
    return size === 3 && codesOk(get(f, 'codes'));
  });
}

// The Crew App writes ArcGIS coded values on a field entry as code and label pairs, exactly two string keys each.
// Only the whole-line cap bounds each string, as with names.
function codesOk(codes: unknown): boolean {
  return (
    Array.isArray(codes) && codes.length <= MAX_FIELD_COUNT && codes.every(codedValueOk)
  );
}

function codedValueOk(value: unknown): boolean {
  if (!isBag(value) || Object.keys(value).length !== 2) return false;
  return typeof get(value, 'code') === 'string' && typeof get(value, 'label') === 'string';
}

export function parseFieldsLine(text: string, now: number = Date.now()): FieldsDayRow | RowReason {
  const bag = parseJsonObject(text);
  if (typeof bag === 'string') return bag;

  if (Object.hasOwn(bag, 'failure')) {
    const problem = keyProblem(bag, CENSUS_FAILURE_KEYS, CENSUS_FAILURE_KEYS);
    if (problem) return problem;
    const source = get(bag, 'source');
    if (!isRegistered(source)) return 'unknown-source';
    const ms = stampMs(get(bag, 'takenAt'));
    if (ms === null || !inWindow(ms, now)) return 'bad-time';
    if (get(bag, 'failure') !== 'field-list-failed') return 'bad-shape';
    return {
      kind: 'fields',
      source,
      day: dayOf(ms),
      takenAt: new Date(ms).toISOString(),
      status: 'field-list-failed',
      fieldCount: null,
      fieldsHash: null,
    };
  }

  const problem = keyProblem(bag, FIELDS_SUCCESS_KEYS, FIELDS_SUCCESS_KEYS);
  if (problem) return problem;
  const source = get(bag, 'source');
  if (!isRegistered(source)) return 'unknown-source';
  const ms = stampMs(get(bag, 'takenAt'));
  if (ms === null || !inWindow(ms, now)) return 'bad-time';
  const fields = get(bag, 'fields');
  const hash = get(bag, 'hash');
  if (typeof hash !== 'string' || !HASH.test(hash)) return 'bad-hash';
  if (Array.isArray(fields) && (fields.length < 1 || fields.length > MAX_FIELD_COUNT)) return 'bad-hash';
  if (!fieldEntriesOk(fields)) return 'bad-shape';
  return {
    kind: 'fields',
    source,
    day: dayOf(ms),
    takenAt: new Date(ms).toISOString(),
    status: 'ok',
    fieldCount: fields.length,
    fieldsHash: hash,
  };
}

function earlier(a: { takenAt: string }, b: { takenAt: string }): boolean {
  return Date.parse(a.takenAt) < Date.parse(b.takenAt);
}

function keepEarliest<T extends { source: string; day: string; status: string; takenAt: string }>(
  rows: readonly T[],
): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.source}\n${row.day}`;
    const held = best.get(key);
    if (held === undefined) {
      best.set(key, row);
      continue;
    }
    const rowOk = row.status === 'ok';
    const heldOk = held.status === 'ok';
    // A success beats any failure for the day. Among equals the earlier stamp wins.
    if ((rowOk && !heldOk) || (rowOk === heldOk && earlier(row, held))) best.set(key, row);
  }
  return [...best.values()].sort((a, b) =>
    a.source === b.source ? (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) : a.source < b.source ? -1 : 1,
  );
}

export function dayRows(
  lines: readonly string[],
  now: number = Date.now(),
): { census: CensusDayRow[]; fields: FieldsDayRow[] } {
  const census: CensusDayRow[] = [];
  const fields: FieldsDayRow[] = [];
  for (const line of lines) {
    const asCensus = parseCensusLine(line, now);
    if (typeof asCensus !== 'string') {
      census.push(asCensus);
      continue;
    }
    const asFields = parseFieldsLine(line, now);
    if (typeof asFields !== 'string') fields.push(asFields);
  }
  return { census: keepEarliest(census), fields: keepEarliest(fields) };
}

function storedDay(value: unknown, ms: number): boolean {
  return typeof value === 'string' && DAY.test(value) && value === dayOf(ms);
}

function isNullish(value: unknown): boolean {
  return value === null || value === undefined;
}

export function parseStoredRow(row: unknown, now: number = Date.now()): CensusDayRow | FieldsDayRow | RowReason {
  if (!isBag(row)) return 'bad-shape';
  const isFields = Object.hasOwn(row, 'field_count') || Object.hasOwn(row, 'fields_hash');
  const allowed = isFields ? STORED_FIELDS_KEYS : STORED_CENSUS_KEYS;
  const problem = keyProblem(row, allowed, allowed);
  if (problem) return problem;

  const source = get(row, 'source');
  if (!isRegistered(source)) return 'unknown-source';
  const ms = stampMs(get(row, 'taken_at'));
  if (ms === null || !inWindow(ms, now) || !storedDay(get(row, 'day'), ms)) return 'bad-time';
  const takenAt = new Date(ms).toISOString();
  const day = dayOf(ms);
  const status = get(row, 'status');

  if (isFields) {
    if (status === 'field-list-failed') {
      if (!isNullish(get(row, 'field_count')) || !isNullish(get(row, 'fields_hash'))) return 'bad-shape';
      return { kind: 'fields', source, day, takenAt, status, fieldCount: null, fieldsHash: null };
    }
    if (status !== 'ok') return 'bad-shape';
    const hash = get(row, 'fields_hash');
    const count = storedCount(get(row, 'field_count'));
    if (typeof hash !== 'string' || !HASH.test(hash)) return 'bad-hash';
    if (count === null || count < 1 || count > MAX_FIELD_COUNT) return 'bad-hash';
    return { kind: 'fields', source, day, takenAt, status: 'ok', fieldCount: count, fieldsHash: hash };
  }

  const version = get(row, 'version');
  if (!isNullish(version) && (typeof version !== 'string' || !VERSION.test(version))) return 'bad-version';
  const basis = get(row, 'basis');
  if (!isNullish(basis) && (typeof basis !== 'string' || !BASES.includes(basis))) return 'bad-basis';

  if (status === 'ok') {
    if (typeof version !== 'string') return 'bad-version';
    const read = countsFrom((k) => get(row, k), COUNT_COLUMNS, get(row, 'total'), storedCount);
    if (!read) return 'bad-count';
    return {
      kind: 'census',
      source,
      day,
      takenAt,
      status: 'ok',
      version,
      basis: isNullish(basis) ? null : (basis as CensusBasis),
      total: read.total,
      counts: read.counts,
    };
  }
  if (!isCensusFailure(status)) return 'bad-shape';
  if (!isNullish(get(row, 'total')) || COUNT_COLUMNS.some((c) => !isNullish(get(row, c)))) return 'bad-count';
  return {
    kind: 'census',
    source,
    day,
    takenAt,
    status,
    version: isNullish(version) ? null : (version as string),
    basis: isNullish(basis) ? null : (basis as CensusBasis),
    total: null,
    counts: null,
  };
}

export function rowValues(row: CensusDayRow | FieldsDayRow): readonly unknown[] {
  if (row.kind === 'fields') {
    return [row.source, row.day, row.takenAt, row.status, row.fieldCount, row.fieldsHash];
  }
  const counts = SEVERITY_ORDER.map((key) => (row.counts === null ? null : row.counts[key]));
  return [row.source, row.day, row.takenAt, row.status, row.version, row.basis, row.total, ...counts];
}
