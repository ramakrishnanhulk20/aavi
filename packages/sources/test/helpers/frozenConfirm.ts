// Byte-for-byte copy of the 0.7.0 confirmCandidates logic, kept only for comparison tests and never imported from src/.
// Only the import paths differ from src/confirm.ts. Not covered: checkTown, checkZip, rowQuery and runPool, which are imported from src/.
import { rowAddress, type HomeKey } from '../../src/address.js';
import {
  checkTown,
  checkZip,
  rowQuery,
  runPool,
  type Confirmed,
} from '../../src/confirm.js';
import type { FeedRow } from '../../src/feed.js';
import { geocode } from '../../src/geocode.js';
import type { Deps, SourceSpec } from '../../src/types.js';

const POOL_SIZE = 5;

export async function frozenConfirmCandidates(
  spec: SourceSpec,
  home: HomeKey,
  visitorMatched: string,
  rows: readonly FeedRow[],
  deps: Deps,
): Promise<Pick<Confirmed, 'kept' | 'unconfirmed'> | 'failed'> {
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
      const address = rowAddress(spec, row);
      if (address === null) {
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
