// Covers asOfFromValue only. It does not cover the layer read or how the answer uses the date.
import fc from 'fast-check';
import { describe, it, expect, vi } from 'vitest';
import { asOfFromValue, DATE_MIN, DATE_MAX } from '../src/asof.js';
import type { Deps } from '../src/types.js';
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

const DAY_MS = 86400000;
const dayText = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const validDay = fc
  .integer({ min: 0, max: (DATE_MAX - DATE_MIN) / DAY_MS })
  .map((days) => dayText(DATE_MIN + days * DAY_MS));

const knownBad = [
  '2026-02-30',
  '2026-1-5',
  ' 2026-11-10',
  '2026-11-10 ',
  '2026-11-10T00:00:00Z',
  '1999-12-31',
  '2100-01-02',
  '',
];

// Text that is not valid day text: wrong shape, an impossible day, or outside the range.
const badText = fc.oneof(
  fc.constantFrom(...knownBad),
  fc.string(),
  fc.tuple(fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 })).map(
    ([y, m, d]) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  ),
  validDay.map((t) => ` ${t}`),
  validDay.map((t) => `${t}T00:00:00Z`),
  validDay.map((t) => t.replace(/-0/g, '-')),
  fc.integer({ min: 0, max: 1998 }).map((y) => `${String(y).padStart(4, '0')}-06-15`),
  fc.integer({ min: 2101, max: 9999 }).map((y) => `${y}-06-15`),
);

const isDayText = (text: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = Date.UTC(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
  return ms >= DATE_MIN && ms <= DATE_MAX && dayText(ms) === text;
};

const anyValue = fc.oneof(inRange, outOfRange, notWhole, badText);

function sentinelDeps(): { deps: Deps; reads: () => number } {
  let count = 0;
  const deps: Deps = {
    now: () => {
      count += 1;
      return new Date(0);
    },
  };
  return { deps, reads: () => count };
}

describe('asOfFromValue', () => {
  it('Feature: arcgis-cities, Property 12: Valid day text returns itself', () => {
    // Feature: arcgis-cities, Property 12: Valid day text returns itself
    const zones = ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Asia/Kolkata'];
    const saved = process.env.TZ;
    try {
      fc.assert(
        fc.property(validDay, fc.constantFrom(...zones), (text, zone) => {
          process.env.TZ = zone;
          expect(asOfFromValue(text, 'record date')).toEqual({ date: text, basis: 'record date' });
        }),
        { numRuns: RUNS_HEAVY },
      );
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });

  it('Feature: arcgis-cities, Property 13: Every other value is an epoch day or unavailable', () => {
    // Feature: arcgis-cities, Property 13: Every other value is an epoch day or unavailable
    const { deps, reads } = sentinelDeps();
    const dateNow = vi.spyOn(Date, 'now');
    try {
      fc.assert(
        fc.property(anyValue, basisArb, (value, basis) => {
          const result = asOfFromValue(value, basis);
          if (typeof value === 'string' && isDayText(value) && basis === 'record date') {
            expect(result).toEqual({ date: value, basis });
            return;
          }
          const epoch =
            typeof value === 'number' && Number.isInteger(value) && value >= DATE_MIN && value <= DATE_MAX;
          if (epoch) expect(result).toEqual({ date: dayText(value), basis });
          else expect(result).toBe('date unavailable');
        }),
        { numRuns: RUNS_HEAVY },
      );
      for (const text of knownBad) expect(asOfFromValue(text, 'record date')).toBe('date unavailable');
      expect(asOfFromValue(undefined, 'record date')).toBe('date unavailable');
      expect(reads()).toBe(0);
      expect(deps.now).toBeDefined();
      expect(dateNow).not.toHaveBeenCalled();
    } finally {
      dateNow.mockRestore();
    }
  });

  it('Feature: source-shapes, Property 15: Dates are UTC days or unavailable', () => {
    // Feature: source-shapes, Property 15: Dates are UTC days or unavailable
    fc.assert(
      fc.property(fc.oneof(inRange, outOfRange, notWhole), basisArb, (value, basis) => {
        const result = asOfFromValue(value, basis);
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
    expect(asOfFromValue(DATE_MIN, 'record date')).toEqual({ date: '2000-01-01', basis: 'record date' });
    expect(asOfFromValue(DATE_MAX, 'record date')).toEqual({ date: '2100-01-01', basis: 'record date' });
    expect(asOfFromValue(DATE_MIN - 1, 'record date')).toBe('date unavailable');
    expect(asOfFromValue(DATE_MAX + 1, 'record date')).toBe('date unavailable');
    expect(asOfFromValue(DATE_MIN + 86400000 - 1, 'layer last edited')).toEqual({
      date: '2000-01-01',
      basis: 'layer last edited',
    });
    expect(asOfFromValue(DATE_MIN + 86400000, 'layer last edited')).toEqual({
      date: '2000-01-02',
      basis: 'layer last edited',
    });
    expect(asOfFromValue(DATE_MIN + 0.5, 'record date')).toBe('date unavailable');
    expect(asOfFromValue('946684800000', 'record date')).toBe('date unavailable');
    expect(asOfFromValue(null, 'record date')).toBe('date unavailable');
    expect(asOfFromValue(Number.NaN, 'record date')).toBe('date unavailable');
  });
});
