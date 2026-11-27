// Does not cover the network, the ZIP check, or rows that carry a wrong value in a class field.
// Those are covered by classify.property.test.ts and lookup.zip.property.test.ts.
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { readFeedReply } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import { wellFormedId } from './helpers/candidateReplies.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = specFor('nys');
if (spec === undefined) throw new Error('nys is not registered');
const nys = spec;

const WHOLE = 'sl_category';
const UTILITY = 'current_public_side_sl';
const HOME = 'customer_sl_material';
const CLASS_FIELDS = [WHOLE, UTILITY, HOME] as const;

function mapKeys(classMap: object | undefined): string[] {
  return Object.keys(classMap ?? {});
}

const wholeKeys = mapKeys(nys.wholeLine?.classMap);
const utilityKeys = mapKeys(nys.utilitySide?.raiseOnly?.[0]?.classMap);
const homeKeys = mapKeys(nys.homeSide?.raiseOnly?.[0]?.classMap);

const word = fc.string({ maxLength: 12 });
const nysRow = fc.record({
  [WHOLE]: fc.oneof(fc.constantFrom(...wholeKeys), word),
  [UTILITY]: fc.oneof(fc.constantFrom(...utilityKeys), word),
  [HOME]: fc.oneof(fc.constantFrom(...homeKeys), word),
  street_address: fc.constantFrom('65 NIAGARA SQ'),
  zip_code: fc.constantFrom('14202', '10001', '12207'),
  extra_column: word,
});
const omitted = fc.subarray([...CLASS_FIELDS]);

describe('missing class fields', () => {
  // Feature: socrata-nys, Property 8: A missing class field never reads milder than unknown
  // **Validates: Requirements 3.9, 14.3**
  it('reads every omitted class field as unknown and never as non-lead', () => {
    fc.assert(
      fc.property(nysRow, omitted, (full, drop) => {
        const raw: Record<string, unknown> = { ...full, ':id': wellFormedId('socrata', 0) };
        for (const field of drop) delete raw[field];

        const outcome = readFeedReply([raw], nys);
        if (outcome.kind !== 'rows') return false;
        const row = outcome.rows[0];
        if (row === undefined) return false;
        for (const field of drop) {
          if (row[field] !== null) return false;
        }
        if (Object.hasOwn(row, 'extra_column')) return false;

        const result = classifyRecord(row, nys);
        const dropped = new Set<string>(drop);

        if (dropped.has(WHOLE)) {
          if (result.wholeLine === 'not-published' || result.wholeLine.class !== 'unknown') return false;
          if (result.wholeLine.raw !== null) return false;
          if (result.overall === 'non-lead' || result.base === 'non-lead') return false;
        }
        if (dropped.has(UTILITY)) {
          const side = result.utilitySide;
          if (side === 'not-published') return false;
          const part = side.parts.find((p) => p.field === UTILITY);
          if (part === undefined || part.class !== 'unknown' || part.raw !== null) return false;
        }
        if (dropped.has(HOME)) {
          const side = result.homeSide;
          if (side === 'not-published') return false;
          const part = side.parts.find((p) => p.field === HOME);
          if (part === undefined || part.class !== 'unknown' || part.raw !== null) return false;
        }
        return true;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
