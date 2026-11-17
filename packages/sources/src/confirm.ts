import type { HomeKey } from './address.js';
import { classify, SEVERITY_ORDER } from './classify.js';
import type { FeedRow } from './feed.js';
import { geocode } from './geocode.js';
import type { Deps, SourceSpec } from './types.js';

export interface Confirmed {
  kept: FeedRow[];
  // Only the whole-line raw value of each row the Geocoder could not pin to one address.
  unconfirmed: unknown[];
}

const POOL_SIZE = 5;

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
      const address = rows[index]?.[spec.addressField];
      if (typeof address !== 'string' || address.length === 0) {
        unsure[index] = true;
        return;
      }
      const input = `${address}, ${spec.locality.city}, ${spec.locality.state} ${home.zip}`;
      const reply = await geocode(input, deps);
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
    unconfirmed: rows.filter((_, index) => unsure[index]).map((row) => row[spec.wholeLineField]),
  };
}

// True when a row we could not confirm reads strictly worse than every kept row
// together. Hiding it would let a possible lead line pass as a lesser class (C1, C7).
export function unconfirmedIsMoreSevere(spec: SourceSpec, result: Confirmed): boolean {
  if (result.unconfirmed.length === 0 || result.kept.length === 0) return false;
  const rank = (raw: unknown): number => SEVERITY_ORDER.indexOf(classify(raw, spec));
  const worstKept = Math.min(...result.kept.map((row) => rank(row[spec.wholeLineField])));
  const worstUnconfirmed = Math.min(...result.unconfirmed.map(rank));
  return worstUnconfirmed < worstKept;
}
