// Does not cover reading files from sources/, file name checks, tie errors, or the atomic write.
// Feature: city-as-data, Property 3: Generator output order is a pure function of the order field
// **Validates: Requirements 2.2, 2.4, 2.11, 2.12, 10.4**
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { renderRegistry, sortEntries, type GeneratedEntry } from '../scripts/gen-registry.js';

const entriesArb = fc
  .uniqueArray(fc.integer({ min: -1000, max: 1000 }), { minLength: 0, maxLength: 12 })
  .chain((orders) =>
    fc.tuple(
      fc.constant(orders),
      fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9]{0,11}$/), {
        minLength: orders.length,
        maxLength: orders.length,
      }),
    ),
  )
  .map(([orders, keys]) =>
    orders.map(
      (order, i): GeneratedEntry => ({
        key: keys[i] as string,
        order,
        relativePath: `../sources/${keys[i] as string}.json`,
      }),
    ),
  );

const keyOrder = (text: string): string[] =>
  [...text.matchAll(/^ {2}\['([a-z0-9]+)', spec\d+\],$/gm)].map((m) => m[1] as string);

describe('Property 3: generator output order follows the order field', () => {
  it('sorts any shuffle of the entries by order and renders keys in that order', () => {
    fc.assert(
      fc.property(
        entriesArb.chain((entries) => fc.tuple(fc.constant(entries), fc.shuffledSubarray(entries, {
          minLength: entries.length,
          maxLength: entries.length,
        }))),
        ([entries, shuffled]) => {
          const expected = [...entries].sort((a, b) => a.order - b.order).map((e) => e.key);
          const sorted = sortEntries(shuffled);
          expect(sorted.map((e) => e.key)).toEqual(expected);
          expect(keyOrder(renderRegistry(sorted))).toEqual(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives the same text for two different shuffles', () => {
    const a: GeneratedEntry = { key: 'aa', order: 2, relativePath: '../sources/aa.json' };
    const b: GeneratedEntry = { key: 'bb', order: 1, relativePath: '../sources/bb.json' };
    expect(renderRegistry(sortEntries([a, b]))).toBe(renderRegistry(sortEntries([b, a])));
  });
});
