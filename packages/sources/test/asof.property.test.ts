// Covers asOfFromEpoch only. It does not cover the layer read or how the answer uses the date.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { asOfFromEpoch, DATE_MIN, DATE_MAX } from '../src/asof.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const BASES = ['record date', 'layer last edited'] as const;
const basisArb = fc.constantFrom(...BASES);

const inRange = fc.oneof(
  fc.integer({ min: DATE_MIN, max: DATE_MAX }),
  fc.constantFrom(DATE_MIN, DATE_MAX, DATE_MIN + 1, DATE_MAX - 1),
  fc.integer({ min: 0, max: 40000 }).map((days) => DATE_MIN + days * 86400000),
);

const outOfRange = fc.oneof(
  fc.integer({ min: Number.MIN_SAFE_INTEGER, max: DATE_MIN - 1 }),
  fc.integer({ min: DATE_MAX + 1, max: Number.MAX_SAFE_INTEGER }),
  fc.constantFrom(DATE_MIN - 1, DATE_MAX + 1),
);

const notWhole = fc.oneof(
  fc.constantFrom(Number.NaN, Infinity, -Infinity, null, undefined, true, false, {}, []),
  fc.string(),
  fc.double({ noInteger: true, noNaN: true, min: DATE_MIN, max: DATE_MAX }),
  inRange.map((n) => String(n)),
  fc.constantFrom(DATE_MIN + 0.5, DATE_MAX - 0.5),
);

describe('asOfFromEpoch', () => {
  it('Feature: source-shapes, Property 15: Dates are UTC days or unavailable', () => {
    // Feature: source-shapes, Property 15: Dates are UTC days or unavailable
    fc.assert(
      fc.property(fc.oneof(inRange, outOfRange, notWhole), basisArb, (value, basis) => {
        const result = asOfFromEpoch(value, basis);
        const valid =
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= DATE_MIN &&
          value <= DATE_MAX;
        if (!valid) {
          expect(result).toBe('date unavailable');
          return;
        }
        expect(result).toEqual({ date: new Date(value).toISOString().slice(0, 10), basis });
        if (typeof result === 'object') {
          expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('bounds, one millisecond outside, and UTC midnight', () => {
    expect(asOfFromEpoch(DATE_MIN, 'record date')).toEqual({ date: '2000-01-01', basis: 'record date' });
    expect(asOfFromEpoch(DATE_MAX, 'record date')).toEqual({ date: '2100-01-01', basis: 'record date' });
    expect(asOfFromEpoch(DATE_MIN - 1, 'record date')).toBe('date unavailable');
    expect(asOfFromEpoch(DATE_MAX + 1, 'record date')).toBe('date unavailable');
    expect(asOfFromEpoch(DATE_MIN + 86400000 - 1, 'layer last edited')).toEqual({
      date: '2000-01-01',
      basis: 'layer last edited',
    });
    expect(asOfFromEpoch(DATE_MIN + 86400000, 'layer last edited')).toEqual({
      date: '2000-01-02',
      basis: 'layer last edited',
    });
    expect(asOfFromEpoch(DATE_MIN + 0.5, 'record date')).toBe('date unavailable');
    expect(asOfFromEpoch('946684800000', 'record date')).toBe('date unavailable');
    expect(asOfFromEpoch(null, 'record date')).toBe('date unavailable');
    expect(asOfFromEpoch(Number.NaN, 'record date')).toBe('date unavailable');
  });
});
