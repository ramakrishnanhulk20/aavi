// Covers the shape of each CountDrop: its baseDay and which counts sit in `fell`, with their values.
// It does not cover which days are listed at all (countDrops.property.test.ts) or the site that shows them.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { countDrops, type CountDayInput } from '../src/countDrops.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

interface Seed {
  ok: boolean;
  version: string;
  lead: number;
  unknown: number;
}

const seedArb = fc.record({
  ok: fc.boolean(),
  version: fc.constantFrom('0.11.1', '0.12.0'),
  lead: fc.integer({ min: 0, max: 1000 }),
  unknown: fc.integer({ min: 0, max: 1000 }),
});

function toDays(seeds: readonly Seed[]): CountDayInput[] {
  return seeds.map((s, i) => ({
    day: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
    status: s.ok ? 'ok' : 'feed-error',
    version: s.version,
    counts: s.ok ? { lead: s.lead, unknown: s.unknown } : null,
  }));
}

describe('Feature: m8-fixes-2, Property 12: fell holds exactly the counts whose own rule fired, measured from the base day of the same version', () => {
  /** **Validates: Requirements 6.10, 6.11, 6.19** */
  it('fell is the set of counts that dropped more than 10% from the nearest earlier ok day of the same version', () => {
    fc.assert(
      fc.property(fc.array(seedArb, { maxLength: 40 }), (seeds) => {
        const days = toDays(seeds);
        for (const drop of countDrops(days)) {
          const at = days.findIndex((d) => d.day === drop.day);
          expect(at).toBeGreaterThan(-1);

          const earlierOk = days
            .slice(0, at)
            .filter((d) => d.status === 'ok' && d.counts !== null && d.version === days[at]!.version);
          const base = earlierOk[earlierOk.length - 1];
          expect(base).toBeDefined();
          expect(drop.baseDay).toBe(base!.day);

          const today = days[at]!.counts!;
          const before = base!.counts!;
          for (const count of ['lead', 'unknown'] as const) {
            const rule = before[count] > 0 && today[count] * 10 < before[count] * 9;
            const entries = drop.fell.filter((f) => f.count === count);
            expect(entries.length).toBe(rule ? 1 : 0);
            if (rule) {
              expect(entries[0]!.before).toBe(before[count]);
              expect(entries[0]!.after).toBe(today[count]);
            }
          }

          expect(drop.fell.length).toBeGreaterThan(0);
          expect(drop.fell.length).toBe(new Set(drop.fell.map((f) => f.count)).size);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
