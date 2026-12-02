import { randomInt as cryptoRandomInt } from 'node:crypto';
import { trimEdges } from './address.js';
import { asOfFromValue, sourceAsOf } from './asof.js';
import { classifyRecord, recordDateValue } from './classify.js';
import { classifierFields, filterStyleFor, queryAddressAt, queryRowAt, querySampleSpace, rowIdOf } from './feed.js';
import { lookup } from './lookup.js';
import { checkFields } from './route.js';
import type { AsOf, Class, Deps, PartResult, SideResult, SourceSpec } from './types.js';
import { buildSampleWhere } from './where.js';

export const SAMPLE_STATES = [
  'answer',
  'address-not-found',
  'more-than-one-address',
  'confirm-address',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
] as const;

export type SampleState = (typeof SAMPLE_STATES)[number];

export const MAX_SAMPLE_COUNT = 100;

// The kind is a fixed code. Nothing from a Feed row or a URL may ever be placed in it (C40).
export class SampleError extends Error {
  readonly kind: string;
  constructor(kind: string) {
    super(kind);
    this.name = 'SampleError';
    this.kind = kind;
  }
}

export interface SampleSummary {
  selected: number;
  counts: Record<SampleState, number>;
  medianMs: number;
  unresolved: number;
}

// Anything but a plain decimal from 1 to 100 is refused, so "+5", "5.0", " 5" and "05" never pass.
export function parseCount(arg: unknown): number | null {
  if (typeof arg !== 'string' || !/^[1-9][0-9]*$/.test(arg)) return null;
  const value = Number(arg);
  return value <= MAX_SAMPLE_COUNT ? value : null;
}

// Floyd's algorithm: k draws and a set of at most k numbers, so a layer with 250,000 rows
// never needs an array of that size and there is no retry loop.
export function selectIndices(N: number, k: number, randomInt: (maxExclusive: number) => number): number[] {
  const m = Math.min(k, N);
  const chosen = new Set<number>();
  for (let j = N - m; j < N; j += 1) {
    const t = randomInt(j + 1);
    chosen.add(chosen.has(t) ? j : t);
  }
  return [...chosen];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const value = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.round(value);
}

// The parameters are numbers only, so an address cannot reach the output through this function.
export function formatSummary(
  selected: number,
  counts: Record<SampleState, number>,
  medianMs: number,
  unresolved = 0,
): string {
  const lines = [`selected: ${selected}`];
  for (const state of SAMPLE_STATES) lines.push(`${state}: ${counts[state]}`);
  if (unresolved > 0) lines.push(`unresolved: ${unresolved}`);
  lines.push(`median ms per lookup: ${Math.round(medianMs)}`);
  return lines.join('\n');
}

// The row's own ZIP is used so the typed text matches what a visitor would type. A missing or blank ZIP gives
// null: no text is typed and no lookup is made. A spec without a ZIP column keeps the 0.5.0 city and state
// text, because its rows can never carry a ZIP and the sample would otherwise look up nothing.
export function sampleInput(spec: SourceSpec, row: { address: string | null; zip: string | null }): string | null {
  if (spec.zipField === undefined) {
    if (spec.locality.city === undefined) return null;
    return `${row.address ?? ''}, ${spec.locality.city}, ${spec.locality.state}`;
  }
  if (typeof row.zip !== 'string') return null;
  const zip = trimEdges(row.zip);
  if (zip === '') return null;
  return `${row.address ?? ''}, ${spec.locality.state} ${zip}`;
}

function emptyCounts(): Record<SampleState, number> {
  return {
    answer: 0,
    'address-not-found': 0,
    'more-than-one-address': 0,
    'confirm-address': 0,
    'no-exact-match': 0,
    'could-not-confirm-unique-match': 0,
    'source-unavailable': 0,
  };
}

export async function runSample(spec: SourceSpec, count: number, deps: Deps = {}): Promise<SampleSummary> {
  const where = buildSampleWhere(spec, filterStyleFor(spec));
  if (where === null) throw new SampleError('bad-spec');

  const space = await querySampleSpace(spec, deps);
  if (space.kind === 'failed') throw new SampleError(space.reason);
  if (space.kind === 'error') throw new SampleError('feed-error');
  if (space.kind === 'bad-count') throw new SampleError('bad-count');
  if (space.kind === 'bad-range') throw new SampleError('bad-range');

  const draw = deps.randomInt ?? cryptoRandomInt;
  const indices = selectIndices(space.size, count, draw);

  const counts = emptyCounts();
  const elapsed: number[] = [];
  let selected = 0;
  let unresolved = 0;

  // One row at a time keeps the load on the city's server small. The address stays in a
  // local variable of this iteration and is never stored, printed or put in an error (C40).
  for (const index of indices) {
    const row = await queryAddressAt(spec, index, deps, space);
    if (row.kind === 'failed') throw new SampleError(row.reason);
    if (row.kind === 'error') throw new SampleError('feed-error');
    // The layer shrank after the count call, so this index no longer exists.
    if (row.kind === 'none') continue;
    if (row.kind === 'unresolved') {
      unresolved += 1;
      continue;
    }

    const input = sampleInput(spec, { address: row.address, zip: row.zip });
    if (input === null) {
      unresolved += 1;
      continue;
    }
    const started = performance.now();
    const result = await lookup(spec, input, deps);
    elapsed.push(performance.now() - started);
    // Only the states a lookup of a single source can end in are counted here.
    if (result.state in counts) counts[result.state as SampleState] += 1;
    selected += 1;
  }

  return { selected, counts, medianMs: median(elapsed), unresolved };
}

// A fixed size, so no caller can ask our server to read more rows from a city (C38).
export const CHECK_COUNT = 5;

const RAW_LIMIT = 120;

export interface CheckPart {
  raw: string;
  // null for a side with no official part (Requirement 4.1)
  class: Class | null;
}

export interface CheckRow {
  rowId: string;
  parts: { wholeLine?: CheckPart; utilitySide?: CheckPart; homeSide?: CheckPart };
  class: Class;
}

export interface CheckResult {
  source: string;
  asOf: AsOf;
  rows: CheckRow[];
}

// A failed read carries a state and nothing else, so no class can leak into it (C3).
export interface CheckFailure {
  state: 'source-unavailable' | 'source-changed';
}

// Plain text, control characters replaced, cut at 120 characters (C25).
function plainRaw(raw: unknown): string {
  let text = '';
  if (typeof raw === 'string') text = raw;
  else if (typeof raw === 'number' && Number.isFinite(raw)) text = String(raw);
  return Array.from(text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '))
    .slice(0, RAW_LIMIT)
    .join('');
}

function wholePart(part: PartResult | 'not-published'): CheckPart | undefined {
  return part === 'not-published' ? undefined : { raw: plainRaw(part.raw), class: part.class };
}

// A side shows the raw value of the part that gave the side its class, so the two never disagree on screen.
function sidePart(side: SideResult): CheckPart | undefined {
  if (side === 'not-published') return undefined;
  const shown = side.parts.find((p) => p.class === side.class) ?? side.parts[0];
  return shown === undefined ? undefined : { raw: plainRaw(shown.raw), class: side.class };
}

function checkAsOf(spec: SourceSpec, rows: readonly unknown[], deps: Deps): AsOf | Promise<AsOf> {
  if (spec.asOf.kind !== 'row-field') return sourceAsOf(spec, deps);
  const dates = rows.map((row) => asOfFromValue(recordDateValue(row, spec), 'record date'));
  const first = dates[0];
  if (first === undefined || typeof first === 'string') return 'date unavailable';
  return dates.every((d) => typeof d !== 'string' && d.date === first.date) ? first : 'date unavailable';
}

export async function checkSample(spec: SourceSpec, deps: Deps = {}): Promise<CheckResult | CheckFailure> {
  const failed: CheckFailure = { state: 'source-unavailable' };
  try {
    const fieldCheck = await checkFields(spec, deps);
    if (fieldCheck !== 'ok') return { state: fieldCheck };

    const space = await querySampleSpace(spec, deps);
    if (space.kind !== 'space') return failed;

    const draw = deps.randomInt ?? cryptoRandomInt;
    const indices = selectIndices(space.size, CHECK_COUNT, draw);
    const fields = classifierFields(spec);

    const kept: { rowId: string; row: unknown }[] = [];
    for (const index of indices) {
      const read = await queryRowAt(spec, index, deps, space, fields);
      // A gap in the ids is expected. A failed read is not, and it ends the whole call.
      if (read.kind === 'none' || read.kind === 'unresolved') continue;
      if (read.kind !== 'row') return failed;
      const rowId = rowIdOf(read.row);
      if (rowId === null) continue;
      kept.push({ rowId, row: read.row });
    }

    const rows: CheckRow[] = kept.map(({ rowId, row }) => {
      const classified = classifyRecord(row, spec);
      const parts: CheckRow['parts'] = {};
      const whole = wholePart(classified.wholeLine);
      const utility = sidePart(classified.utilitySide);
      const home = sidePart(classified.homeSide);
      if (whole !== undefined) parts.wholeLine = whole;
      if (utility !== undefined) parts.utilitySide = utility;
      if (home !== undefined) parts.homeSide = home;
      return { rowId, parts, class: classified.overall };
    });

    const asOf = await checkAsOf(
      spec,
      kept.map((k) => k.row),
      deps,
    );
    return { source: spec.key, asOf, rows };
  } catch {
    return failed;
  }
}
