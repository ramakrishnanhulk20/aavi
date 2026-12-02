// Covers countDrops on generated day lists: which days are listed and why.
// It does not cover the Store read, the route, or how the page draws the days.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SEVERITY_ORDER } from '@aavi/sources';
import { countDrops, type CityDay } from '../src/cities';

type Counts = NonNullable<CityDay['counts']>;

const dayArb = fc.record({
  ok: fc.boolean(),
  lead: fc.integer({ min: 0, max: 1000 }),
  galvanized: fc.integer({ min: 0, max: 1000 }),
  unknown: fc.integer({ min: 0, max: 1000 }),
  nonLead: fc.integer({ min: 0, max: 1000 }),
});

interface DaySeed {
  ok: boolean;
  lead: number;
  galvanized: number;
  unknown: number;
  nonLead: number;
}

function toDays(rows: readonly DaySeed[]): CityDay[] {
  return rows.map((r, i) => {
    const day = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    if (!r.ok) return { day, status: 'feed-error', total: null, counts: null };
    const values = [r.lead, r.galvanized, r.unknown, r.nonLead];
    const built: Partial<Record<(typeof SEVERITY_ORDER)[number], number>> = {};
    SEVERITY_ORDER.forEach((c, k) => {
      built[c] = values[k]!;
    });
    const counts = built as Counts;
    return { day, status: 'ok', total: values.reduce((a, b) => a + b, 0), counts };
  });
}

function weight(d: CityDay): number {
  return d.counts!.lead + d.counts!.unknown;
}

describe('countDrops properties', () => {
  it('lists exactly the days that fell more than 10% from the nearest earlier ok day', () => {
    fc.assert(
      fc.property(fc.array(dayArb, { maxLength: 40 }), (rows) => {
        const days = toDays(rows);
        const expected: string[] = [];
        let previous: CityDay | null = null;
        for (const d of days) {
          if (d.status !== 'ok' || d.counts === null) continue;
          if (previous !== null && weight(previous) > 0 && weight(d) * 10 < weight(previous) * 9) {
            expected.push(d.day);
          }
          previous = d;
        }
        expect([...countDrops(days)]).toEqual(expected);
      }),
    );
  });

  it('never lists a day without an earlier ok day or a fall above 10%', () => {
    fc.assert(
      fc.property(fc.array(dayArb, { maxLength: 40 }), (rows) => {
        const days = toDays(rows);
        for (const listed of countDrops(days)) {
          const at = days.findIndex((d) => d.day === listed);
          const earlier = days.slice(0, at).filter((d) => d.status === 'ok');
          expect(earlier.length).toBeGreaterThan(0);
          const previous = earlier[earlier.length - 1]!;
          expect(weight(days[at]!) * 10).toBeLessThan(weight(previous) * 9);
        }
      }),
    );
  });
});
