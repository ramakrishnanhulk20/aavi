// Does not cover: the census lines, field order, or the hash itself, which the parser only checks for shape.
// Feature: m8-fixes, a fields line is accepted exactly when each entry has name and type, plus optionally code and label pairs within the caps
// Validates: Requirements 1.16, 1.17
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseFieldsLine, type FieldsDayRow } from '../src/censusRow.js';
import { MAX_FIELD_COUNT } from '../src/feed.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const SOURCE = [...specs.keys()][0] as string;
const HASH = 'c'.repeat(64);

// No cap on one code string, as for names. Four entries of LONG_CODE stay under the 500,000 character line cap.
// A single code of LINE_CAP characters pushes the line over it.
const LONG_CODE = 100_000;
const LINE_CAP = 500_000;

const text = fc.stringMatching(/^[A-Za-z0-9 _-]{1,20}$/);

const pairOf = (code: string, label = '') => ({ code, label });

const goodCodes = fc.oneof(
  fc.array(fc.record({ code: text, label: fc.oneof(text, fc.constant('')) }), { maxLength: 30 }),
  fc.constant(Array.from({ length: MAX_FIELD_COUNT }, (_, i) => pairOf(`c${i}`))),
  fc.constant([pairOf('x'.repeat(LONG_CODE))]),
);

const badPair = fc.oneof(
  text,
  fc.integer(),
  fc.constant(null),
  fc.record({ code: text }),
  fc.record({ label: text }),
  fc.record({ code: fc.integer(), label: text }),
  fc.record({ code: text, label: fc.integer() }),
  fc.record({ code: text, label: fc.constant(null) }),
  fc.record({ code: text, label: text, extra: text }),
);

const badCodes = fc.oneof(
  fc.constant(null),
  fc.integer(),
  text,
  fc.constant({}),
  fc.array(text, { minLength: 1, maxLength: 5 }),
  fc.tuple(fc.array(fc.record({ code: text, label: text }), { maxLength: 5 }), badPair).map(([a, bad]) => [...a, bad]),
  fc.constant(Array.from({ length: MAX_FIELD_COUNT + 1 }, (_, i) => pairOf(`c${i}`))),
  fc.constant([pairOf('x'.repeat(LINE_CAP))]),
);

const extraKey = fc.constantFrom('alias', 'domain', 'Codes', 'length', 'description');

interface Entry {
  readonly value: Record<string, unknown>;
  readonly valid: boolean;
}

const entry: fc.Arbitrary<Entry> = fc.oneof(
  fc.record({ name: text, type: text }).map((value) => ({ value, valid: true })),
  fc.record({ name: text, type: text, codes: goodCodes }).map((value) => ({ value, valid: true })),
  fc.record({ name: text, type: text, codes: badCodes }).map((value) => ({ value, valid: false })),
  fc
    .record({ name: text, type: text, extra: extraKey, codes: fc.option(goodCodes, { nil: undefined }) })
    .map(({ extra, ...rest }) => ({ value: { ...rest, [extra]: 'x' }, valid: false })),
);

const entries = fc.array(entry, { minLength: 1, maxLength: 4 });

describe('fields line entries', () => {
  it('accepts a line exactly when every entry is name and type, plus optionally good code and label pairs', () => {
    fc.assert(
      fc.property(entries, (list) => {
        const line = JSON.stringify({
          source: SOURCE,
          takenAt: '2026-12-01T10:00:00.000Z',
          fields: list.map((e) => e.value),
          hash: HASH,
        });
        const row = parseFieldsLine(line, NOW);
        if (list.every((e) => e.valid)) {
          expect(row).toEqual({
            kind: 'fields',
            source: SOURCE,
            day: '2026-12-01',
            takenAt: '2026-12-01T10:00:00.000Z',
            status: 'ok',
            fieldCount: list.length,
            fieldsHash: HASH,
          });
          expect(Object.keys(row as FieldsDayRow).sort()).toEqual(
            ['day', 'fieldCount', 'fieldsHash', 'kind', 'source', 'status', 'takenAt'],
          );
        } else {
          expect(typeof row).toBe('string');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
