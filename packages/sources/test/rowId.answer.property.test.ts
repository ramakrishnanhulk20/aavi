// Does not cover how a Row_Id is requested or written by a dialect, or the matcher's own use of it.
// Covers only that classifyRecord, rowAddress and buildAnswer ignore the Row_Id on the rows they read.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildAnswer } from '../src/answer.js';
import { rowAddress } from '../src/address.js';
import { classifyRecord } from '../src/classify.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { feedRow, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Built from parts so no address-shaped literal sits in the file.
const MATCHED = ['2', 'Example', 'Plaza,', 'Testville,', 'ZZ,', '00000'].join(' ');

const ANSWER_KEYS = [
  'state',
  'matchedAddress',
  'class',
  'base',
  'wholeLine',
  'utilitySide',
  'homeSide',
  'recordCount',
  'sourceName',
  'sourceUrl',
  'asOf',
].sort();

// Long and marked, so it cannot appear in a generated field by chance.
const rowIdText = fc.stringMatching(/^[0-9a-f]{16}$/).map((hex) => `rid-${hex}-ZQX`);

const specAndRows = sourceSpec.chain((spec) =>
  fc
    .array(feedRow(spec), { minLength: 1, maxLength: 6 })
    .chain((rows) =>
      fc
        .tuple(fc.array(rowIdText, { minLength: rows.length, maxLength: rows.length }), fc.array(rowIdText, { minLength: rows.length, maxLength: rows.length }))
        .map(([idsA, idsB]) => ({ spec, rows, idsA, idsB })),
    ),
);

const withIds = (rows: readonly FeedRow[], ids: readonly string[]): FeedRow[] =>
  rows.map((row, i) => ({ ...row, [ROW_ID_PROPERTY]: ids[i]! }));

const withoutId = (rows: readonly FeedRow[]): FeedRow[] =>
  rows.map((row) => {
    const { [ROW_ID_PROPERTY]: _dropped, ...rest } = row as Record<string, unknown>;
    return rest as FeedRow;
  });

describe('the Row_Id stays out of class and Answer', () => {
  // Feature: address-match, Property 5: The Row_Id never reaches a class, an Answer, or any response
  // **Validates: Requirements 2.4, 2.7, 2.9**
  it('Property 5: class, address and Answer are identical with any id values or none', () => {
    fc.assert(
      fc.property(specAndRows, ({ spec, rows, idsA, idsB }) => {
        const base = withoutId(rows);
        const a = withIds(rows, idsA);
        const b = withIds(rows, idsB);

        base.forEach((row, i) => {
          const expected = classifyRecord(row, spec);
          expect(classifyRecord(a[i]!, spec)).toEqual(expected);
          expect(classifyRecord(b[i]!, spec)).toEqual(expected);
          const address = rowAddress(spec, row);
          expect(rowAddress(spec, a[i]!)).toBe(address);
          expect(rowAddress(spec, b[i]!)).toBe(address);
        });

        const answer = buildAnswer(spec, MATCHED, base);
        expect(buildAnswer(spec, MATCHED, a)).toEqual(answer);
        expect(buildAnswer(spec, MATCHED, b)).toEqual(answer);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: address-match, Property 5: The Row_Id never reaches a class, an Answer, or any response
  // **Validates: Requirements 2.4, 2.7, 2.9**
  it('Property 5: the Answer has no id property and no id text, and only the existing keys', () => {
    fc.assert(
      fc.property(specAndRows, ({ spec, rows, idsA }) => {
        const answer = buildAnswer(spec, MATCHED, withIds(rows, idsA));
        const json = JSON.stringify(answer);

        expect(Object.keys(answer).sort()).toEqual(ANSWER_KEYS);
        expect(json).not.toContain(ROW_ID_PROPERTY);
        for (const id of idsA) expect(json).not.toContain(id);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
