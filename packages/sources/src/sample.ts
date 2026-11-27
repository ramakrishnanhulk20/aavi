import { randomInt as cryptoRandomInt } from 'node:crypto';
import { trimEdges } from './address.js';
import { filterStyleFor, queryAddressAt, querySampleSpace } from './feed.js';
import { lookup } from './lookup.js';
import type { Deps, SourceSpec } from './types.js';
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
    counts[result.state] += 1;
    selected += 1;
  }

  return { selected, counts, medianMs: median(elapsed), unresolved };
}
