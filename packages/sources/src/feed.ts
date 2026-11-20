import { guardedJson, TIMEOUT_MS } from './net.js';
import type { GuardJsonResult } from './net.js';
import type { FailReason } from './net.js';
import { declaredParts } from './parts.js';
import type { Deps, SourceSpec } from './types.js';
import { buildSampleWhere } from './where.js';

// ArcGIS dialect constant, verified for the Detroit layer. Rows are ordered by it so
// "the first candidate in Feed order" is the same row on every run.
export const OBJECT_ID_FIELD = 'OBJECTID';

// A grouped reply with more groups than this is treated as cut short (C21).
export const MAX_GROUPS = 1000;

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
  | { kind: 'address'; address: string | null }
  | { kind: 'none' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type LayerDateOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

// One more than the five candidates we can confirm, so a sixth row proves the list is cut short.
const CANDIDATE_LIMIT = 6;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function queryUrl(spec: SourceSpec, params: Record<string, string>): string {
  return `${spec.endpoint}/query?${new URLSearchParams(params).toString()}`;
}

// A slow city server gets its own limit from the spec. The default is the shared 10 seconds.
function readJson(spec: SourceSpec, url: string, deps: Deps): Promise<GuardJsonResult> {
  return guardedJson(url, deps, spec.timeoutMs ?? TIMEOUT_MS);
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

function partFields(spec: SourceSpec): string[] {
  return [...new Set(declaredParts(spec).map((d) => d.part.field))];
}

function candidateFields(spec: SourceSpec): string {
  const names = [spec.addressField, ...partFields(spec)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  if (spec.cityField !== undefined) names.push(spec.cityField);
  return [...new Set(names)].join(',');
}

// The read argument defaults to readFeedReply; lookup passes its own import so a test can replace step d.
export async function queryCandidates(
  spec: SourceSpec,
  where: string,
  deps: Deps = {},
  read: (body: unknown) => FeedOutcome = readFeedReply,
): Promise<FeedOutcome> {
  const url = queryUrl(spec, {
    f: 'json',
    where,
    // Only the fields the answer reads, so no other column ever arrives (C27).
    outFields: candidateFields(spec),
    returnGeometry: 'false',
    orderByFields: OBJECT_ID_FIELD,
    resultRecordCount: String(CANDIDATE_LIMIT),
  });
  const result = await readJson(spec, url, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  return read(result.value);
}

// Turns a parsed Feed reply into an outcome. Split out so a test can replace it.
export function readFeedReply(body: unknown): FeedOutcome {
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  // A cut-short list could hide the exact home, so it is never treated as complete (C7, C21).
  if (body.exceededTransferLimit === true || rows.length >= CANDIDATE_LIMIT) return { kind: 'incomplete' };
  return { kind: 'rows', rows };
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

// One statistics query: a count of OBJECTID per distinct combination of the given fields.
// No resultRecordCount is sent, because it would cap the groups without saying so.
async function groupedStatistics(spec: SourceSpec, fields: string[], deps: Deps): Promise<GroupedReply> {
  const url = queryUrl(spec, {
    f: 'json',
    where: '1=1',
    returnGeometry: 'false',
    groupByFieldsForStatistics: fields.join(','),
    outStatistics: JSON.stringify([
      { statisticType: 'count', onStatisticField: OBJECT_ID_FIELD, outStatisticFieldName: 'n' },
    ]),
  });
  const result = await readJson(spec, url, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const body = result.value;
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  return { kind: 'rows', rows, truncated: body.exceededTransferLimit === true || rows.length > MAX_GROUPS };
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
  const url = queryUrl(spec, {
    f: 'json',
    where: where ?? '1=1',
    returnCountOnly: 'true',
  });
  const result = await readJson(spec, url, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const body = result.value;
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const count = body.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return { kind: 'bad-count' };
  return { kind: 'count', count };
}

// A body without editingInfo gives an undefined value, which the caller reads as no date.
export async function queryLayerEditDate(spec: SourceSpec, deps: Deps = {}): Promise<LayerDateOutcome> {
  const result = await readJson(spec, `${spec.endpoint}?f=json`, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const body = result.value;
  if (!isObject(body)) return { kind: 'value', value: undefined };
  if (hasErrorObject(body)) return { kind: 'error' };
  const info = body.editingInfo;
  return { kind: 'value', value: isObject(info) ? info.dataLastEditDate : undefined };
}

// The sample reads one address by position. exceededTransferLimit is ignored on purpose:
// with a record count of 1 the server may set it, and it does not make the row wrong.
export async function queryAddressAt(spec: SourceSpec, index: number, deps: Deps = {}): Promise<AddressOutcome> {
  const where = buildSampleWhere(spec);
  if (where === null) return { kind: 'error' };

  const url = queryUrl(spec, {
    f: 'json',
    where,
    outFields: spec.addressField,
    returnGeometry: 'false',
    orderByFields: OBJECT_ID_FIELD,
    resultOffset: String(index),
    resultRecordCount: '1',
  });
  const result = await readJson(spec, url, deps);
  if (!result.ok) return { kind: 'failed', reason: result.reason };
  const body = result.value;
  if (!isObject(body)) return { kind: 'failed', reason: 'bad-shape' };
  if (hasErrorObject(body)) return { kind: 'error' };

  const rows = attributesOf(body.features);
  if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
  const row = rows[0];
  if (row === undefined) return { kind: 'none' };
  const address = row[spec.addressField];
  return { kind: 'address', address: typeof address === 'string' ? address : null };
}
