import * as arcgis from './dialects/arcgis.js';
import * as socrata from './dialects/socrata.js';
import { guardedJson, TIMEOUT_MS } from './net.js';
import type { GuardJsonResult } from './net.js';
import type { FailReason } from './net.js';
import { declaredParts } from './parts.js';
import type { Deps, SourceSpec } from './types.js';
import { buildSampleWhere } from './where.js';

export { OBJECT_ID_FIELD } from './dialects/arcgis.js';

// The ArcGIS group cap. Only groupCap reads it (C21).
export const MAX_GROUPS = 1000;

const SOCRATA_MAX_GROUPS = 5000;

// A reply with the wrong shape is not a Feed error object, so it gets its own reason.
export type FeedFailReason = FailReason | 'bad-shape';

export type FeedRow = Readonly<Record<string, unknown>>;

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

export type RequestKind = 'candidates' | 'group' | 'count' | 'address' | 'record-date';

// Both dialect files satisfy this. The dialect files hold request text and reply reading only.
export interface Dialect {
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
  recordDateUrl(spec: SourceSpec): string;
  readRecordDate(body: unknown): LayerDateOutcome;
}

const DIALECTS: Partial<Record<SourceSpec['dialect'], Dialect>> = { arcgis, socrata };

function dialectFor(spec: SourceSpec): Dialect {
  const dialect = DIALECTS[spec.dialect];
  if (dialect === undefined) throw new Error('no dialect for spec');
  return dialect;
}

// One more than the five candidates we can confirm, so a sixth row proves the list is cut short.
const CANDIDATE_LIMIT = 6;

export function groupCap(spec: SourceSpec): number {
  return spec.dialect === 'socrata' ? SOCRATA_MAX_GROUPS : MAX_GROUPS;
}

// A slow city server gets its own limit from the spec. The default is the shared 10 seconds.
export function timeoutFor(spec: SourceSpec, kind: RequestKind): number {
  if (kind === 'group') return spec.groupTimeoutMs ?? spec.timeoutMs ?? TIMEOUT_MS;
  return spec.timeoutMs ?? TIMEOUT_MS;
}

// The one guardedJson call in this file. The app token goes only to the spec's own host.
function readJson(spec: SourceSpec, kind: RequestKind, url: string, deps: Deps): Promise<GuardJsonResult> {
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

function candidateFields(spec: SourceSpec): string[] {
  const names = [spec.addressField, ...partFields(spec)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  if (spec.cityField !== undefined) names.push(spec.cityField);
  if (spec.zipField !== undefined) names.push(spec.zipField);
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

// The sample reads one address by position. A dialect with a second step finds the row id by
// position first, because a deep offset is far cheaper when only the id is selected. A dialect with a second step finds the row id by
// position first, because a deep offset is far cheaper when only the id is selected.
export async function queryAddressAt(spec: SourceSpec, index: number, deps: Deps = {}): Promise<AddressOutcome> {
  const where = buildSampleWhere(spec);
  if (where === null) return { kind: 'error' };

  const dialect = dialectFor(spec);
  const result = await readJson(spec, 'address', dialect.addressAtUrl(spec, index, where), deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const first = dialect.readAddressAt(spec, result.value);
  if (first.kind !== 'row-id') return first;
  if (dialect.addressByIdUrl === undefined || dialect.readAddressById === undefined) return { kind: 'unresolved' };

  const second = await readJson(spec, 'address', dialect.addressByIdUrl(spec, first.quoted), deps);
  if (!second.ok) return { kind: 'failed', reason: second.reason };
  return dialect.readAddressById(spec, second.value);
}
