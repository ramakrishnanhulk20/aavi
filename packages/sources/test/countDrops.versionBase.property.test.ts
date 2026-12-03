// Covers which base a listed day gets when package versions alternate, and that days of other
// versions never change a version's own listings. It does not cover the 10 percent rule itself
// (countDrops.property.test.ts), the shape of `fell` (countDrops.fell.property.test.ts) or the site.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { countDrops, type CountDayInput } from '../src/countDrops.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

interface Seed {
  ok: boolean;
  lead: number;
  unknown: number;
}

const VERSIONS = ['0.11.2', '0.12.0'] as const;

const seedArb = fc.record({
  ok: fc.boolean(),
  lead: fc.integer({ min: 0, max: 1000 }),
  unknown: fc.integer({ min: 0, max: 1000 }),
});

// Each version has its own seeds. `order` says which version owns each position. A day is named
// by its version and its place within that version, so the same day keeps its name in any order.
const casesArb = fc.record({
  a: fc.array(seedArb, { maxLength: 15 }),
  b: fc.array(seedArb, { maxLength: 15 }),
  order: fc.array(fc.boolean(), { maxLength: 30 }),
});

function build(a: readonly Seed[], b: readonly Seed[], order: readonly boolean[]): CountDayInput[] {
  const seeds = [a, b];
  const used = [0, 0];
  const days: CountDayInput[] = [];
  const take = (which: 0 | 1): void => {
    const s = seeds[which]![used[which]!];
    if (s === undefined) return;
    days.push({
      day: `${VERSIONS[which]}#${used[which]}`,
      status: s.ok ? 'ok' : 'feed-error',
      version: VERSIONS[which],
      counts: s.ok ? { lead: s.lead, unknown: s.unknown } : null,
    });
    used[which]! += 1;
  };
  for (const isB of order) take(isB ? 1 : 0);
  while (used[0]! < a.length) take(0);
  while (used[1]! < b.length) take(1);
  return days;
}

function listedOf(days: readonly CountDayInput[], version: string): string[] {
  return countDrops(days)
    .filter((d) => d.day.startsWith(`${version}#`))
    .map((d) => d.day);
}

describe('Feature: m8-fixes-2, Property 15: One base per version, and a returning version keeps its own base', () => {
  /** **Validates: Requirements 6.5, 6.6, 6.21** */
  it('each listed day has the nearest earlier ok day of its own version as base', () => {
    fc.assert(
      fc.property(casesArb, ({ a, b, order }) => {
        const days = build(a, b, order);
        for (const drop of countDrops(days)) {
          const at = days.findIndex((d) => d.day === drop.day);
          const own = days[at]!;
          const earlier = days
            .slice(0, at)
            .filter((d) => d.version === own.version && d.status === 'ok' && d.counts !== null);
          expect(earlier.length).toBeGreaterThan(0);
          expect(drop.baseDay).toBe(earlier[earlier.length - 1]!.day);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 6.5, 6.6, 6.21** */
  it('the first ok day of each version is never listed', () => {
    fc.assert(
      fc.property(casesArb, ({ a, b, order }) => {
        const days = build(a, b, order);
        const listed = new Set(countDrops(days).map((d) => d.day));
        for (const version of VERSIONS) {
          const first = days.find((d) => d.version === version && d.status === 'ok' && d.counts !== null);
          if (first !== undefined) expect(listed.has(first.day)).toBe(false);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 6.5, 6.6, 6.21** */
  it('moving days of other versions between two days of one version does not change what is listed', () => {
    fc.assert(
      fc.property(casesArb, ({ a, b, order }) => {
        const days = build(a, b, order);
        const reversed = build(a, b, [...order].reverse());
        const grouped = build(a, b, []);
        const alternating = build(a, b, order.map((_, i) => i % 2 === 0));
        for (const version of VERSIONS) {
          const expected = listedOf(days, version);
          expect(listedOf(reversed, version)).toEqual(expected);
          expect(listedOf(grouped, version)).toEqual(expected);
          expect(listedOf(alternating, version)).toEqual(expected);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a returning version keeps its own base across a different version', () => {
    const days: CountDayInput[] = [
      { day: 'd1', status: 'ok', version: '0.11.2', counts: { lead: 17126, unknown: 5 } },
      { day: 'd2', status: 'ok', version: '0.12.0', counts: { lead: 10, unknown: 5 } },
      { day: 'd3', status: 'ok', version: '0.11.2', counts: { lead: 0, unknown: 5 } },
    ];
    expect(countDrops(days)).toEqual([
      { day: 'd3', baseDay: 'd1', fell: [{ count: 'lead', before: 17126, after: 0 }] },
    ]);
  });
});
