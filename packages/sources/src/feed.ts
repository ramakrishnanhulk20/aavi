import { createHash } from 'node:crypto';
import * as arcgis from './dialects/arcgis.js';
import * as ckan from './dialects/ckan.js';
import * as socrata from './dialects/socrata.js';
import { guardedJson, TIMEOUT_MS } from './net.js';
import type { GuardJsonResult } from './net.js';
import type { FailReason } from './net.js';
import { declaredParts, specFieldNames } from './parts.js';
import type { Deps, SourceSpec } from './types.js';
import { buildSampleWhere } from './where.js';
import type { FilterStyle } from './where.js';

export { OBJECT_ID_FIELD } from './dialects/arcgis.js';

// The ArcGIS group cap. Only groupCap reads it (C21).
export const MAX_GROUPS = 1000;

const SOCRATA_MAX_GROUPS = 5000;

// A reply with the wrong shape is not a Feed error object, so it gets its own reason.
export type FeedFailReason = FailReason | 'bad-shape';

export type FeedRow = Readonly<Record<string, unknown>>;

// The property a dialect writes the row's own id to, as text. Only the matcher reads it.
export const ROW_ID_PROPERTY = '__rowId';

// The row's id as text, or null when the row has none.
export function rowIdOf(row: FeedRow): string | null {
  const id = row[ROW_ID_PROPERTY];
  return typeof id === 'string' && id !== '' ? id : null;
}

export type FeedOutcome =
  | { kind: 'rows'; rows: FeedRow[] }
  | { kind: 'incomplete' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type GroupOutcome =
  | { kind: 'groups'; groups: { value: unknown; n: unknown }[] }
  | { kind: 'truncated' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type CountOutcome =
  | { kind: 'count'; count: number }
  | { kind: 'bad-count' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type AddressOutcome =
  | { kind: 'address'; address: string | null; zip: string | null }
  | { kind: 'none' }
  | { kind: 'unresolved' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

// What a two-step dialect finds in its first reply: a checked, quoted row id to ask for next.
export type AddressStepOne = AddressOutcome | { kind: 'row-id'; quoted: string };

export type LayerDateOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type GroupedRead =
  | { kind: 'rows'; rows: Record<string, unknown>[]; serverCut: boolean }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type RequestKind = 'candidates' | 'group' | 'count' | 'address' | 'record-date' | 'range' | 'fields';

// Above any real city's column count, so a reply is bounded without failing a real one (C21).
export const MAX_FIELD_COUNT = 2000;

// One published coded value. A value the city gives no label for has an empty label.
export interface CodedValue {
  code: string;
  label: string;
}

export interface FieldInfo {
  name: string;
  type: string;
  codes?: readonly CodedValue[];
}

export type FieldListOutcome =
  | { kind: 'fields'; fields: FieldInfo[] }
  | { kind: 'failed'; reason: FeedFailReason };

// What a dialect hands back before the shared checks run.
export type FieldListRead =
  | { kind: 'fields'; fields: readonly unknown[] }
  | { kind: 'failed'; reason: 'bad-shape' };

// A sample draws positions 0 to size - 1 and adds first to each, so a table whose ids do not start at 0 still works.
export interface SampleSpace {
  size: number;
  first: number;
}

export type SampleSpaceOutcome =
  | { kind: 'space'; size: number; first: number }
  | { kind: 'bad-count' }
  | { kind: 'bad-range' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type RangeOutcome =
  | { kind: 'range'; lo: number; hi: number }
  | { kind: 'bad-range' }
  | { kind: 'failed'; reason: FeedFailReason };

// Every dialect file satisfies this. The dialect files hold request text and reply reading only.
export interface Dialect {
  filterStyle(spec: SourceSpec): FilterStyle;
  rangeUrl?(spec: SourceSpec): string;
  readRange?(body: unknown): RangeOutcome;
  candidateUrl(spec: SourceSpec, where: string, fields: readonly string[], limit: number): string;
  readCandidates(body: unknown, fields: readonly string[], limit: number): FeedOutcome;
  groupedUrl(spec: SourceSpec, fields: readonly string[], cap: number): string;
  readGroups(body: unknown, fields: readonly string[]): GroupedRead;
  countUrl(spec: SourceSpec, where: string | undefined): string;
  readCount(body: unknown): CountOutcome;
  addressAtUrl(spec: SourceSpec, index: number, where: string): string;
  readAddressAt(spec: SourceSpec, body: unknown): AddressStepOne;
  addressByIdUrl?(spec: SourceSpec, quotedId: string): string;
  readAddressById?(spec: SourceSpec, body: unknown): AddressOutcome;
  rowAtUrl(spec: SourceSpec, position: number, where: string, fields: readonly string[]): string;
  readRowAt(body: unknown, fields: readonly string[]): RowAtOutcome;
  rowByIdUrl(spec: SourceSpec, rowId: string, fields: readonly string[]): string | null;
  recordDateUrl(spec: SourceSpec): string;
  readRecordDate(body: unknown): LayerDateOutcome;
  fieldListUrl(spec: SourceSpec): string | readonly string[];
  readFieldList(spec: SourceSpec, bodies: readonly unknown[]): FieldListRead;
}

// Why one drawn row could not be read. Each failure of the one read maps to exactly one of these.
export type DrawFailureReason = 'timeout' | 'transport-limit' | 'feed-error' | 'bad-shape';

// A reply cut by our size or redirect limits is a transport limit. A reply that is not JSON has the wrong shape.
// Every other failure to reach the city's server is a feed error.
function drawFailureReason(reason: FeedFailReason): DrawFailureReason {
  switch (reason) {
    case 'timeout':
      return 'timeout';
    case 'too-large':
    case 'redirect-limit':
      return 'transport-limit';
    case 'bad-json':
    case 'bad-shape':
      return 'bad-shape';
    default:
      return 'feed-error';
  }
}

// One drawn row with every field the classifier reads, its address, its ZIP and town when declared, and ROW_ID_PROPERTY.
export type RowAtOutcome =
  | { kind: 'row'; row: FeedRow }
  | { kind: 'none' }
  | { kind: 'unresolved' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: DrawFailureReason };

const DIALECTS: Partial<Record<SourceSpec['dialect'], Dialect>> = { arcgis, socrata, ckan };

function dialectFor(spec: SourceSpec): Dialect {
  const dialect = DIALECTS[spec.dialect];
  if (dialect === undefined) throw new Error('no dialect for spec');
  return dialect;
}

// One more than the five candidates we can confirm, so a sixth row proves the list is cut short.
const CANDIDATE_LIMIT = 6;

export function filterStyleFor(spec: SourceSpec): FilterStyle {
  return dialectFor(spec).filterStyle(spec);
}

export function groupCap(spec: SourceSpec): number {
  return spec.dialect === 'arcgis' ? MAX_GROUPS : SOCRATA_MAX_GROUPS;
}

// The limit of crypto randomInt, which draws the Sample_Id.
const MAX_SAMPLE_SIZE = 2 ** 48 - 1;

// A slow city server gets its own limit from the spec. The default is the shared 10 seconds.
export function timeoutFor(spec: SourceSpec, kind: RequestKind): number {
  if (kind === 'group') return spec.groupTimeoutMs ?? spec.timeoutMs ?? TIMEOUT_MS;
  return spec.timeoutMs ?? TIMEOUT_MS;
}

// The one guardedJson call in this file. The app token goes only to the spec's own host.
// A closed gate sends nothing and reads as an unreachable source.
async function readJson(spec: SourceSpec, kind: RequestKind, url: string, deps: Deps): Promise<GuardJsonResult> {
  if (deps.beforeRequest !== undefined && !(await deps.beforeRequest(spec.key))) {
    return { ok: false, reason: 'network' };
  }
  let headers: Record<string, string> | undefined;
  if (
    spec.dialect === 'socrata' &&
    typeof deps.appToken === 'string' &&
    deps.appToken !== '' &&
    new URL(url).host === new URL(spec.endpoint).host
  ) {
    headers = { 'X-App-Token': deps.appToken };
  }
  return guardedJson(url, deps, timeoutFor(spec, kind), headers);
}

function partFields(spec: SourceSpec): string[] {
  return [...new Set(declaredParts(spec).map((d) => d.part.field))];
}

// Only the fields the classifier and the record date read. No address, house number, town or ZIP (C27, C40).
export function classifierFields(spec: SourceSpec): string[] {
  const names = partFields(spec);
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  return [...new Set(names)];
}

function candidateFields(spec: SourceSpec): string[] {
  const names = [spec.addressField, ...partFields(spec)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  if (spec.cityField !== undefined) names.push(spec.cityField);
  if (spec.zipField !== undefined) names.push(spec.zipField);
  if (spec.houseNumberField !== undefined) names.push(spec.houseNumberField);
  if (spec.fractionField !== undefined) names.push(spec.fractionField);
  if (spec.unitField !== undefined) names.push(spec.unitField);
  return [...new Set(names)];
}

// The read argument defaults to readFeedReply; lookup passes its own import so a test can replace step d.
export async function queryCandidates(
  spec: SourceSpec,
  where: string,
  deps: Deps = {},
  read: (body: unknown, spec?: SourceSpec) => FeedOutcome = readFeedReply,
): Promise<FeedOutcome> {
  const url = dialectFor(spec).candidateUrl(spec, where, candidateFields(spec), CANDIDATE_LIMIT);
  const result = await readJson(spec, 'candidates', url, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  return read(result.value, spec);
}

// Turns a parsed Feed reply into an outcome. Split out so a test can replace it.
// With no spec it reads as ArcGIS.
export function readFeedReply(body: unknown, spec?: SourceSpec): FeedOutcome {
  if (spec === undefined) return arcgis.readCandidates(body, [], CANDIDATE_LIMIT);
  return dialectFor(spec).readCandidates(body, candidateFields(spec), CANDIDATE_LIMIT);
}

export type PartGroupOutcome =
  | { kind: 'groups'; groups: { values: Record<string, unknown>; n: unknown }[] }
  | { kind: 'truncated' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

type GroupedReply =
  | { kind: 'rows'; rows: Record<string, unknown>[]; truncated: boolean }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

async function groupedStatistics(spec: SourceSpec, fields: string[], deps: Deps): Promise<GroupedReply> {
  const dialect = dialectFor(spec);
  const cap = groupCap(spec);
  const result = await readJson(spec, 'group', dialect.groupedUrl(spec, fields, cap), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const read = dialect.readGroups(result.value, fields);
  if (read.kind !== 'rows') return read;
  return { kind: 'rows', rows: read.rows, truncated: read.serverCut || read.rows.length > cap };
}

export async function queryGroupedCounts(spec: SourceSpec, deps: Deps = {}): Promise<GroupOutcome> {
  const field = spec.wholeLine?.field;
  if (field === undefined) return { kind: 'error' };
  const reply = await groupedStatistics(spec, [field], deps);
  if (reply.kind !== 'rows') return reply;
  if (reply.truncated) return { kind: 'truncated' };
  return {
    kind: 'groups',
    groups: reply.rows.map((attributes) => ({ value: attributes[field], n: attributes.n })),
  };
}

// Groups by every declared Part field. A group list the server cut short would give wrong totals (C21).
export async function queryPartGroups(spec: SourceSpec, deps: Deps = {}): Promise<PartGroupOutcome> {
  const fields = partFields(spec);
  const reply = await groupedStatistics(spec, fields, deps);
  if (reply.kind !== 'rows') return reply;
  if (reply.truncated) return { kind: 'truncated' };
  return {
    kind: 'groups',
    groups: reply.rows.map((attributes) => ({
      values: Object.fromEntries(fields.map((f) => [f, attributes[f]])),
      n: attributes.n,
    })),
  };
}

export async function queryCount(spec: SourceSpec, where?: string, deps: Deps = {}): Promise<CountOutcome> {
  const dialect = dialectFor(spec);
  const result = await readJson(spec, 'count', dialect.countUrl(spec, where), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  return dialect.readCount(result.value);
}

export async function queryLayerEditDate(spec: SourceSpec, deps: Deps = {}): Promise<LayerDateOutcome> {
  const dialect = dialectFor(spec);
  const result = await readJson(spec, 'record-date', dialect.recordDateUrl(spec), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  return dialect.readRecordDate(result.value);
}

function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = (x[i] as string).codePointAt(0)! - (y[i] as string).codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

// Exactly the two string keys, so a stray key never reaches the hash.
function isCodedValue(value: unknown): value is CodedValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('code') || !keys.includes('label')) return false;
  const v = value as Record<string, unknown>;
  return typeof v.code === 'string' && typeof v.label === 'string';
}

function copyCodedValue(value: CodedValue): CodedValue {
  return { code: value.code, label: value.label };
}

// By code, then by label, so the order is the same when two entries share a code.
function compareCodedValues(a: CodedValue, b: CodedValue): number {
  return compareCodePoints(a.code, b.code) || compareCodePoints(a.label, b.label);
}

// Every URL the dialect names is read, and any failure fails the whole call, so no partial list is returned (C3).
// Shape, size cap, duplicates and order are checked here once for all dialects.
export async function queryFieldList(spec: SourceSpec, deps: Deps = {}): Promise<FieldListOutcome> {
  const dialect = dialectFor(spec);
  const named = dialect.fieldListUrl(spec);
  const urls = typeof named === 'string' ? [named] : named;
  const bodies: unknown[] = [];
  for (const url of urls) {
    const result = await readJson(spec, 'fields', url, deps);
    if (!result.ok) return { kind: 'failed', reason: result.reason };
    bodies.push(result.value);
  }
  const read = dialect.readFieldList(spec, bodies);
  if (read.kind !== 'fields') return { kind: 'failed', reason: 'bad-shape' };
  if (!Array.isArray(read.fields) || read.fields.length > MAX_FIELD_COUNT) {
    return { kind: 'failed', reason: 'bad-shape' };
  }
  const fields: FieldInfo[] = [];
  const seen = new Set<string>();
  for (const entry of read.fields as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return { kind: 'failed', reason: 'bad-shape' };
    const { name, type, codes } = entry as Record<string, unknown>;
    if (typeof name !== 'string' || typeof type !== 'string') return { kind: 'failed', reason: 'bad-shape' };
    if (seen.has(name)) return { kind: 'failed', reason: 'bad-shape' };
    seen.add(name);
    if (codes === undefined) {
      fields.push({ name, type });
    } else if (Array.isArray(codes) && codes.every(isCodedValue)) {
      fields.push({ name, type, codes: codes.map(copyCodedValue).sort(compareCodedValues) });
    } else {
      return { kind: 'failed', reason: 'bad-shape' };
    }
  }
  fields.sort((a, b) => compareCodePoints(a.name, b.name));
  return { kind: 'fields', fields };
}

// Names the inputs of fieldFingerprint. Change it in the same version as any change to those inputs.
// fields-v1 hashed coded values by code alone. fields-v2 hashes each code with its label.
export const FINGERPRINT_SCHEME = 'fields-v2';

// A pure function of the list. Entries and codes are put in order here, so input order never matters.
export function fieldFingerprint(fields: readonly FieldInfo[]): string {
  const entries = [...fields]
    .sort((a, b) => compareCodePoints(a.name, b.name))
    .map((f) => [f.name, f.type, f.codes === undefined ? null : [...f.codes].sort(compareCodedValues).map((c) => [c.code, c.label])]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

// The names the fingerprint covers, from the same lister the duplicate-name check uses. Driven by the
// spec alone, so an unrelated new column never changes the hash.
// Each name is written as the live list writes it, with its table prefix added before duplicates are removed,
// so a name read from both tables is covered under both (C14).
export function fieldCoverage(spec: SourceSpec): string[] {
  const named = specFieldNames(spec).map((entry) =>
    spec.dialect === 'ckan' ? ckan.fieldListPrefix(spec, entry.name, entry.table) : entry.name,
  );
  return [...new Set(named)];
}

function liveCoveredNames(spec: SourceSpec): string[] {
  return fieldCoverage(spec);
}

// The covered names the live list lacks, as the live list writes them. These are our own spec's names.
export function missingFieldNames(spec: SourceSpec, liveFields: readonly FieldInfo[]): string[] {
  const live = new Set(liveFields.map((f) => f.name));
  return liveCoveredNames(spec).filter((name) => !live.has(name));
}

// The one place covered names are matched against a live list and hashed. A covered name the live list
// lacks gives 'fields-missing', never a hash, so a short list cannot pass as a fingerprint (C3, C14).
export function specFingerprint(spec: SourceSpec, liveFields: readonly FieldInfo[]): string {
  const wanted = new Set(liveCoveredNames(spec));
  const covered = liveFields.filter((f) => wanted.has(f.name));
  if (new Set(covered.map((f) => f.name)).size !== wanted.size) return 'fields-missing';
  return fieldFingerprint(covered);
}

const FIELD_LIST_WINDOW_MS = 15 * 60 * 1000;
const fieldListCache = new Map<string, { fields: FieldInfo[]; fetchedAt: number }>();

// One read per source per 15 minutes in this process. A failed read is never stored, so the next call retries.
export async function cachedFieldList(spec: SourceSpec, deps: Deps = {}): Promise<FieldListOutcome> {
  const now = (deps.now?.() ?? new Date()).getTime();
  const hit = fieldListCache.get(spec.key);
  if (hit !== undefined && now >= hit.fetchedAt && now - hit.fetchedAt <= FIELD_LIST_WINDOW_MS) {
    return { kind: 'fields', fields: hit.fields };
  }
  const out = await queryFieldList(spec, deps);
  if (out.kind === 'fields') fieldListCache.set(spec.key, { fields: out.fields, fetchedAt: now });
  return out;
}

// The sample size. A dialect without a range counts the matching rows. A dialect with a range reads
// the lowest and highest row id once, so no count scan runs on a large table.
export async function querySampleSpace(spec: SourceSpec, deps: Deps = {}): Promise<SampleSpaceOutcome> {
  const where = buildSampleWhere(spec, filterStyleFor(spec));
  if (where === null) return { kind: 'error' };

  const dialect = dialectFor(spec);
  if (dialect.rangeUrl === undefined || dialect.readRange === undefined) {
    const total = await queryCount(spec, where, deps);
    if (total.kind === 'count') return { kind: 'space', size: total.count, first: 0 };
    return total;
  }

  const result = await readJson(spec, 'range', dialect.rangeUrl(spec), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const read = dialect.readRange(result.value);
  if (read.kind !== 'range') return read;
  const size = read.hi - read.lo + 1;
  if (!Number.isSafeInteger(size) || size > MAX_SAMPLE_SIZE) return { kind: 'bad-range' };
  return { kind: 'space', size, first: read.lo };
}

// The offset, or for a dialect with a range the row id, that a sample index stands for.
// Null when the index is not a whole number inside the measured space.
function samplePosition(dialect: Dialect, index: number, space?: SampleSpace): number | null {
  if (dialect.rangeUrl === undefined) return index;
  if (space === undefined) return null;
  const position = space.first + index;
  const last = space.first + space.size - 1;
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    !Number.isSafeInteger(position) ||
    position < space.first ||
    position > last
  ) {
    return null;
  }
  return position;
}

// The sample reads one address by position. A dialect with a second step finds the row id by
// position first, because a deep offset is far cheaper when only the id is selected.
// A dialect with a range reads by row id instead, and the id is checked here because this is the one
// place it is written into the request text.
export async function queryAddressAt(
  spec: SourceSpec,
  index: number,
  deps: Deps = {},
  space?: SampleSpace,
): Promise<AddressOutcome> {
  const where = buildSampleWhere(spec, filterStyleFor(spec));
  if (where === null) return { kind: 'error' };

  const dialect = dialectFor(spec);
  const position = samplePosition(dialect, index, space);
  if (position === null) return { kind: 'error' };

  const result = await readJson(spec, 'address', dialect.addressAtUrl(spec, position, where), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const first = dialect.readAddressAt(spec, result.value);
  if (first.kind !== 'row-id') return first;
  if (dialect.addressByIdUrl === undefined || dialect.readAddressById === undefined) return { kind: 'unresolved' };

  const second = await readJson(spec, 'address', dialect.addressByIdUrl(spec, first.quoted), deps);
  if (!second.ok) return { kind: 'failed', reason: second.reason };
  return dialect.readAddressById(spec, second.value);
}

// The accuracy draw reads the whole row in one request, so its class can be computed from that row alone.
export async function queryRowAt(
  spec: SourceSpec,
  index: number,
  deps: Deps = {},
  space?: SampleSpace,
  only?: readonly string[],
): Promise<RowAtOutcome> {
  const where = buildSampleWhere(spec, filterStyleFor(spec));
  if (where === null) return { kind: 'error' };

  const dialect = dialectFor(spec);
  const position = samplePosition(dialect, index, space);
  if (position === null) return { kind: 'error' };

  try {
    // A caller that passes `only` asks for those fields and no others, so no address field is requested.
    const fields = only ?? candidateFields(spec);
    if (dialect.addressByIdUrl === undefined) {
      const result = await readJson(spec, 'address', dialect.rowAtUrl(spec, position, where, fields), deps);
      if (!result.ok) return { kind: 'failed', reason: drawFailureReason(result.reason) };
      return dialect.readRowAt(result.value, fields);
    }

    // Two steps: a deep offset is cheap only when the id alone is selected, so the whole row is read by id.
    const idStep = await readJson(spec, 'address', dialect.addressAtUrl(spec, position, where), deps);
    if (!idStep.ok) return { kind: 'failed', reason: drawFailureReason(idStep.reason) };
    const first = dialect.readAddressAt(spec, idStep.value);
    if (first.kind === 'none') return { kind: 'none' };
    // The check sampler drops a row whose id the dialect refuses (Requirement 9.6). The accuracy draw
    // must count that same row as a draw failure, so only a caller passing `only` gets this.
    if (first.kind === 'unresolved' && only !== undefined) return { kind: 'unresolved' };
    if (first.kind === 'failed') return { kind: 'failed', reason: drawFailureReason(first.reason) };
    if (first.kind !== 'row-id') return { kind: 'failed', reason: 'bad-shape' };

    const rowUrl = dialect.rowByIdUrl(spec, first.quoted.slice(1, -1), fields);
    if (rowUrl === null) return { kind: 'failed', reason: 'bad-shape' };
    const rowStep = await readJson(spec, 'address', rowUrl, deps);
    if (!rowStep.ok) return { kind: 'failed', reason: drawFailureReason(rowStep.reason) };
    const read = dialect.readRowAt(rowStep.value, fields);
    if (read.kind === 'none' || read.kind === 'unresolved') return { kind: 'failed', reason: 'bad-shape' };
    return read;
  } catch {
    return { kind: 'error' };
  }
}

// Reads the one row whose own id is rowId, with the same fields, timeout, size cap and row limit as queryRowAt.
// An id the dialect refuses to quote makes no request and is an error.
export async function queryRowById(spec: SourceSpec, rowId: string, deps: Deps = {}): Promise<RowAtOutcome> {
  try {
    const dialect = dialectFor(spec);
    const fields = candidateFields(spec);
    const url = dialect.rowByIdUrl(spec, rowId, fields);
    if (url === null) return { kind: 'error' };
    const result = await readJson(spec, 'address', url, deps);
    if (!result.ok) return { kind: 'failed', reason: drawFailureReason(result.reason) };
    return dialect.readRowAt(result.value, fields);
  } catch {
    return { kind: 'error' };
  }
}
