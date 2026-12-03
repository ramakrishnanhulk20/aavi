// Covers which days countDrops lists, over generated day lists.
// It does not cover the shape of `fell` entries (Property 12 and the regression
// tests do), the site's use of the function, or the index exports.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { countDrops, type CountDayInput } from '../src/countDrops.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const dayArb = fc.record({
  status: fc.constantFrom('ok', 'ok', 'ok', 'feed-error', 'timeout'),
  version: fc.constantFrom('0.2.0', '0.3.0', '0.4.0'),
  lead: fc.integer({ min: 0, max: 40 }),
  unknown: fc.integer({ min: 0, max: 40 }),
});

function toDays(
  rows: readonly { status: string; version: string; lead: number; unknown: number }[],
): CountDayInput[] {
  return rows.map((r, i) => ({
    day: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
    status: r.status,
    version: r.version,
    counts: r.status === 'ok' ? { lead: r.lead, unknown: r.unknown } : null,
  }));
}

function fellMoreThanTenPercent(before: number, after: number): boolean {
  return before > 0 && after * 10 < before * 9;
}

function expectedDays(days: readonly CountDayInput[]): string[] {
  const listed: string[] = [];
  days.forEach((d, i) => {
    if (d.status !== 'ok' || d.counts === null) return;
    let base: CountDayInput | undefined;
    for (let j = i - 1; j >= 0; j--) {
      if (days[j]!.status === 'ok' && days[j]!.counts !== null && days[j]!.version === d.version) {
        base = days[j];
        break;
      }
    }
    if (!base) return;
    const b = base.counts!;
    if (
      fellMoreThanTenPercent(b.lead, d.counts.lead) ||
      fellMoreThanTenPercent(b.unknown, d.counts.unknown)
    ) {
      listed.push(d.day);
    }
  });
  return listed;
}

describe('countDrops', () => {
  // Feature: m8-fixes-2, Property 8
  // **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16**
  it('lists exactly the days where lead or unknown each fell more than 10% from the nearest earlier ok day of the same version', () => {
    fc.assert(
      fc.property(fc.array(dayArb, { maxLength: 40 }), (rows) => {
        const days = toDays(rows);
        expect(countDrops(days).map((d) => d.day)).toEqual(expectedDays(days));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 8
  it('never lists a non-ok day and names an earlier ok day as the base', () => {
    fc.assert(
      fc.property(fc.array(dayArb, { maxLength: 40 }), (rows) => {
        const days = toDays(rows);
        for (const drop of countDrops(days)) {
          const at = days.findIndex((d) => d.day === drop.day);
          const baseAt = days.findIndex((d) => d.day === drop.baseDay);
          expect(days[at]!.status).toBe('ok');
          expect(baseAt).toBeGreaterThanOrEqual(0);
          expect(baseAt).toBeLessThan(at);
          expect(days[baseAt]!.status).toBe('ok');
          expect(days[baseAt]!.version).toBe(days[at]!.version);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 8
  it('does not list an exact 10 percent fall, and skips a zero base', () => {
    const mk = (a: number, b: number, c: number, d: number): CountDayInput[] => [
      { day: '2027-01-01', status: 'ok', version: 'v', counts: { lead: a, unknown: c } },
      { day: '2027-01-02', status: 'ok', version: 'v', counts: { lead: b, unknown: d } },
    ];
    expect(countDrops(mk(100, 90, 0, 0))).toEqual([]);
    expect(countDrops(mk(100, 89, 0, 0)).map((x) => x.day)).toEqual(['2027-01-02']);
    expect(countDrops(mk(0, 0, 0, 0))).toEqual([]);
  });

  // Feature: m8-fixes-2, Property 8
  it('keeps the base of a version across a different version between', () => {
    const days: CountDayInput[] = [
      { day: '2027-01-01', status: 'ok', version: '0.11.2', counts: { lead: 17126, unknown: 5 } },
      { day: '2027-01-02', status: 'ok', version: '0.12.0', counts: { lead: 17126, unknown: 5 } },
      { day: '2027-01-03', status: 'ok', version: '0.11.2', counts: { lead: 0, unknown: 5 } },
    ];
    const out = countDrops(days);
    expect(out.map((x) => x.day)).toEqual(['2027-01-03']);
    expect(out[0]!.baseDay).toBe('2027-01-01');
  });
});
