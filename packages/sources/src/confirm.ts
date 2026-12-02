import { asciiUpper, rowAddress, trimEdges, type HomeKey } from './address.js';
import { classifyRecord, SEVERITY_ORDER } from './classify.js';
import type { FeedRow } from './feed.js';
import { geocode } from './geocode.js';
import type { Deps, SourceSpec } from './types.js';

export interface Confirmed {
  kept: FeedRow[];
  // The rows the Geocoder could not pin to one address.
  unconfirmed: FeedRow[];
  // One verdict per input row, in input order, so no row is tested twice.
  verdicts: RowVerdict[];
}

const POOL_SIZE = 5;

export type TownCheck = 'not-declared' | 'same' | 'differs' | 'unusable';

// The city's filter only narrows. We decide locally, on the whole trimmed and
// upper-cased value, never on a substring (C1, C9).
export function checkTown(spec: SourceSpec, row: FeedRow, town: string): TownCheck {
  if (spec.cityField === undefined) return 'not-declared';
  const raw = row[spec.cityField];
  if (typeof raw !== 'string') return 'unusable';
  const trimmed = trimEdges(raw);
  if (trimmed === '') return 'unusable';
  return asciiUpper(trimmed) === town ? 'same' : 'differs';
}

export type ZipCheck = 'not-declared' | 'same' | 'differs' | 'unusable';

// Whole trimmed value against the visitor's ZIP, never a substring (C1, C9).
export function checkZip(spec: SourceSpec, row: FeedRow, zip: string): ZipCheck {
  if (spec.zipField === undefined) return 'not-declared';
  const raw = row[spec.zipField];
  if (typeof raw !== 'string') return 'unusable';
  const trimmed = trimEdges(raw);
  if (trimmed === '') return 'unusable';
  return trimmed === zip ? 'same' : 'differs';
}

// The recorder builds the same text, so fixtures match what lookup sends.
export function rowQuery(spec: SourceSpec, address: string, zip: string): string {
  const parts = [address];
  if (spec.locality.city !== undefined) parts.push(spec.locality.city);
  parts.push(`${spec.locality.state} ${zip}`);
  return parts.join(', ');
}

// Runs task(0..count-1) with at most `limit` in flight. Workers check stop()
// before starting each new task, so one failure ends the fan-out early.
export async function runPool(
  count: number,
  limit: number,
  task: (index: number) => Promise<void>,
  stop: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (!stop()) {
      const index = next++;
      if (index >= count) return;
      await task(index);
    }
  };
  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(limit, count); i++) workers.push(worker());
  await Promise.all(workers);
}

export type RowVerdict =
  | 'keep'
  | 'drop-town-differs'
  | 'drop-zip-differs'
  | 'drop-geocodes-elsewhere'
  | 'unconfirmed-town-unusable'
  | 'unconfirmed-zip-unusable'
  | 'unconfirmed-address-unusable'
  | 'unconfirmed-unit-present'
  | 'unconfirmed-geocoder-matches-not-one';

// Anything that is not null or blank text counts as a unit, because a value we cannot read could still name a unit.
function hasUnit(spec: SourceSpec, row: FeedRow): boolean {
  if (spec.unitField === undefined) return false;
  const unit = row[spec.unitField];
  if (unit === null || unit === undefined) return false;
  return typeof unit !== 'string' || trimEdges(unit) !== '';
}

export class GeocoderFailed extends Error {
  constructor() {
    super('The Geocoder call failed.');
    this.name = 'GeocoderFailed';
  }
}

// The one row-against-address comparison in the package (C8). A single Geocoder
// match that differs from the target is a drop, as in 0.7.0: the row is a
// different home. Zero or several matches stay unconfirmed. A failed call
// throws GeocoderFailed.
export async function rowPasses(
  spec: SourceSpec,
  row: FeedRow,
  home: { town: string; zip: string },
  targetMatchedAddress: string,
  deps: Deps,
): Promise<RowVerdict> {
  const townCheck = checkTown(spec, row, home.town);
  const zipCheck = checkZip(spec, row, home.zip);
  // A proven difference wins over an unusable value: another ZIP is not the home.
  if (townCheck === 'differs') return 'drop-town-differs';
  if (zipCheck === 'differs') return 'drop-zip-differs';
  if (townCheck === 'unusable') return 'unconfirmed-town-unusable';
  if (zipCheck === 'unusable') return 'unconfirmed-zip-unusable';
  // A unit row is another dwelling at the same street address, so it cannot answer for the plain home.
  if (hasUnit(spec, row)) return 'unconfirmed-unit-present';
  const address = rowAddress(spec, row);
  if (address === null) return 'unconfirmed-address-unusable';
  if (deps.beforeRequest !== undefined && !(await deps.beforeRequest('census'))) throw new GeocoderFailed();
  const reply = await geocode(rowQuery(spec, address, home.zip), deps);
  if (!reply.ok) throw new GeocoderFailed();
  if (reply.matches.length !== 1) return 'unconfirmed-geocoder-matches-not-one';
  return reply.matches[0]?.matchedAddress === targetMatchedAddress ? 'keep' : 'drop-geocodes-elsewhere';
}

export type ConfirmResult = 'keep' | 'unconfirmed' | 'drop';

export function toConfirmResult(verdict: RowVerdict): ConfirmResult {
  if (verdict === 'keep') return 'keep';
  return verdict.startsWith('unconfirmed-') ? 'unconfirmed' : 'drop';
}

// The Feed filter only proposes rows. A row is kept when the Geocoder, given the
// row's own address, returns exactly one match identical to the visitor's (C9, C7).
// Any failed call discards every result, because a partial set could hide a worse
// record for the same home.
export async function confirmCandidates(
  spec: SourceSpec,
  home: HomeKey,
  visitorMatched: string,
  rows: readonly FeedRow[],
  deps: Deps,
): Promise<Confirmed | 'failed'> {
  const results: (ConfirmResult | undefined)[] = rows.map(() => undefined);
  const verdicts: RowVerdict[] = rows.map(() => 'unconfirmed-address-unusable');
  let failed = false;

  await runPool(
    rows.length,
    POOL_SIZE,
    async (index) => {
      const row = rows[index];
      // A missing row is never dropped quietly: it could hide a worse record (C7).
      if (row === undefined) {
        results[index] = 'unconfirmed';
        return;
      }
      try {
        const verdict = await rowPasses(spec, row, home, visitorMatched, deps);
        verdicts[index] = verdict;
        results[index] = toConfirmResult(verdict);
      } catch (error) {
        if (!(error instanceof GeocoderFailed)) throw error;
        failed = true;
      }
    },
    () => failed,
  );

  if (failed) return 'failed';
  return {
    kept: rows.filter((_, index) => results[index] === 'keep'),
    unconfirmed: rows.filter((_, index) => results[index] === 'unconfirmed'),
    verdicts,
  };
}

// True when a row we could not confirm reads strictly worse than every kept row
// together. Hiding it would let a possible lead line pass as a lesser class (C1, C7).
export function unconfirmedIsMoreSevere(spec: SourceSpec, result: Confirmed): boolean {
  if (result.unconfirmed.length === 0 || result.kept.length === 0) return false;
  const rank = (row: FeedRow): number => SEVERITY_ORDER.indexOf(classifyRecord(row, spec).overall);
  const worstKept = Math.min(...result.kept.map(rank));
  const worstUnconfirmed = Math.min(...result.unconfirmed.map(rank));
  return worstUnconfirmed < worstKept;
}
