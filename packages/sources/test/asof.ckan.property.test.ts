// Covers lastModifiedAsOf only. It does not cover the resource_show read or how an answer carries the date.
import fc from 'fast-check';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { lastModifiedAsOf } from '../src/asof.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const DAY0 = Date.UTC(2000, 0, 1);
const DAY_COUNT = (Date.UTC(2100, 0, 1) - DAY0) / 86400000;

const dayArb = fc.oneof(
  fc.integer({ min: 0, max: DAY_COUNT }),
  fc.constantFrom(0, DAY_COUNT),
).map((n) => new Date(DAY0 + n * 86400000).toISOString().slice(0, 10));

const pad = (n: number) => String(n).padStart(2, '0');
const timeArb = fc.tuple(
  fc.integer({ min: 0, max: 23 }),
  fc.integer({ min: 0, max: 59 }),
  fc.integer({ min: 0, max: 59 }),
  fc.option(fc.stringMatching(/^\d{1,9}$/), { nil: undefined }),
).map(([h, m, s, f]) => `${pad(h)}:${pad(m)}:${pad(s)}${f === undefined ? '' : `.${f}`}`);

const ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'];
const originalTz = process.env.TZ;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('Feature: ckan-pittsburgh, Property 14: The record date is the first ten characters of `last_modified`', () => {
  // **Validates: Requirements 10.4, 10.5, 10.8, 10.10, 19.5, 20.5**
  it('returns the day text whatever the zone or the clock', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2031, 6, 4, 12));
    fc.assert(
      fc.property(dayArb, timeArb, fc.constantFrom(...ZONES), (day, time, zone) => {
        process.env.TZ = zone;
        expect(lastModifiedAsOf(`${day}T${time}`)).toEqual({ date: day, basis: 'dataset last updated' });
      }),
      { numRuns: RUNS_HEAVY },
    );
    expect(clock).not.toHaveBeenCalled();
  });

  it('gives date unavailable for a zone suffix, a missing time, a bad day or a trailing newline', () => {
    const unavailable = 'date unavailable';
    const badDay = fc.oneof(
      fc.integer({ min: 0, max: 1999 }).map((y) => `${String(y).padStart(4, '0')}-06-15`),
      fc.integer({ min: 2101, max: 9999 }).map((y) => `${y}-06-15`),
      fc.constantFrom('2100-01-02', '1999-12-31', '2026-02-30', '2025-13-01', '2025-00-10', '2025-04-31', '2023-02-29'),
      fc.tuple(fc.integer({ min: 2000, max: 2099 }), fc.integer({ min: 13, max: 99 }), fc.integer({ min: 1, max: 28 }))
        .map(([y, m, d]) => `${y}-${pad(m)}-${pad(d)}`),
    );
    const zoneSuffix = fc.constantFrom('Z', 'z', '+00:00', '-05:00', '+0530', '+05', ' UTC');
    fc.assert(
      fc.property(
        fc.oneof(
          fc.tuple(dayArb, timeArb, zoneSuffix).map(([d, t, z]) => `${d}T${t}${z}`),
          fc.tuple(dayArb, timeArb).map(([d, t]) => `${d}T${t}\n`),
          fc.tuple(dayArb, timeArb).map(([d, t]) => ` ${d}T${t}`),
          fc.tuple(dayArb, timeArb).map(([d, t]) => `${d} ${t}`),
          dayArb,
          dayArb.map((d) => `${d}T`),
          dayArb.map((d) => `${d}T12:30`),
          dayArb.map((d) => `${d}T12:30:00.`),
          fc.tuple(badDay, timeArb).map(([d, t]) => `${d}T${t}`),
          fc.constant(''),
          fc.constantFrom(null, undefined, 20250923, 1.5, true, {}, [], new Date(0)),
        ),
        (value) => {
          expect(lastModifiedAsOf(value)).toBe(unavailable);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
