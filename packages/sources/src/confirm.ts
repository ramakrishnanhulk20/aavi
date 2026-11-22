import { asciiUpper, trimEdges, type HomeKey } from './address.js';
import { classifyRecord, SEVERITY_ORDER } from './classify.js';
import type { FeedRow } from './feed.js';
import { geocode } from './geocode.js';
import type { Deps, SourceSpec } from './types.js';

export interface Confirmed {
  kept: FeedRow[];
  // The rows the Geocoder could not pin to one address.
  unconfirmed: FeedRow[];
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
  const keep: boolean[] = rows.map(() => false);
  const unsure: boolean[] = rows.map(() => false);
  let failed = false;

  await runPool(
    rows.length,
    POOL_SIZE,
    async (index) => {
      const row = rows[index];
      // A missing row is never dropped quietly: it could hide a worse record (C7).
      if (row === undefined) {
        unsure[index] = true;
        return;
      }
      const townCheck = checkTown(spec, row, home.town);
      const zipCheck = checkZip(spec, row, home.zip);
      // A proven difference wins over an unusable value: another ZIP is not the home.
      if (townCheck === 'differs' || zipCheck === 'differs') return;
      if (townCheck === 'unusable' || zipCheck === 'unusable') {
        unsure[index] = true;
        return;
      }
      const address = row[spec.addressField];
      if (typeof address !== 'string' || address.length === 0) {
        unsure[index] = true;
        return;
      }
      const reply = await geocode(rowQuery(spec, address, home.zip), deps);
      if (!reply.ok) {
        failed = true;
        return;
      }
      if (reply.matches.length !== 1) {
        unsure[index] = true;
        return;
      }
      keep[index] = reply.matches[0]?.matchedAddress === visitorMatched;
    },
    () => failed,
  );

  if (failed) return 'failed';
  return {
    kept: rows.filter((_, index) => keep[index]),
    unconfirmed: rows.filter((_, index) => unsure[index]),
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
