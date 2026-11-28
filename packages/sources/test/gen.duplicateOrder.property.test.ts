// Covers only the tie check inside sortEntries. Reading files, key checks and rendering are not covered here.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GenError, sortEntries, type GeneratedEntry } from '../scripts/gen-registry.js';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/);

// Distinct keys, so every entry has its own file name.
const entriesArb = fc
  .uniqueArray(keyArb, { minLength: 2, maxLength: 8 })
  .chain((keys) =>
    fc
      .array(fc.integer({ min: 0, max: 5 }), { minLength: keys.length, maxLength: keys.length })
      .map((orders) => ({
        keys,
        entries: keys.map(
          (key, i): GeneratedEntry => ({
            key,
            order: orders[i] as number,
            relativePath: `../sources/${key}.json`,
          }),
        ),
      })),
  )
  .filter(({ entries }) => new Set(entries.map((e) => e.order)).size < entries.length);

describe('sortEntries duplicate order', () => {
  it('Property 2: Duplicate order values fail the generator and name both files', () => {
    // **Validates: Requirements 1.5**
    fc.assert(
      fc.property(entriesArb, fc.nat(), ({ entries }, shift) => {
        const rotated = entries.map((_, i) => entries[(i + shift) % entries.length] as GeneratedEntry);
        let thrown: unknown;
        try {
          sortEntries(rotated);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(GenError);
        const message = (thrown as GenError).message;
        const match = /^(\S+) and (\S+) both have order (\d+)$/.exec(message);
        expect(match).not.toBeNull();
        const [, first, second, order] = match as RegExpExecArray;
        expect(first).not.toBe(second);
        const sameOrder = entries
          .filter((e) => e.order === Number(order))
          .map((e) => `${e.key}.json`);
        expect(sameOrder).toContain(first);
        expect(sameOrder).toContain(second);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
