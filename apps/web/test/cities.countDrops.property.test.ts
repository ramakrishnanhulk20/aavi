// Covers the site's count drops: the days shapeCities lists equal the day strings of the engine's
// countDrops for the same stored days, and cities.ts keeps no copy of the rule. It does not cover
// the engine rule itself (its own test file does), the Store read, the route, or the page.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CENSUS_TABLE, SEVERITY_ORDER, countDrops } from '@aavi/sources';
import { shapeCities } from '../src/cities';

// Feature: m8-fixes-2, Property 8: countDrops lists exactly the days where lead or unknown
// each independently fell more than 10% from the base day.

const NOW = Date.parse('2027-03-01T12:00:00.000Z');
const VERSIONS = ['0.2.0', '0.3.0', '0.4.0'] as const;

interface DaySeed {
  ok: boolean;
  version: (typeof VERSIONS)[number];
  counts: readonly number[];
}

const seedArb = fc.record({
  ok: fc.boolean(),
  version: fc.constantFrom(...VERSIONS),
  counts: fc.tuple(
    fc.integer({ min: 0, max: 40 }),
    fc.integer({ min: 0, max: 40 }),
    fc.integer({ min: 0, max: 40 }),
    fc.integer({ min: 0, max: 40 }),
  ),
});

function dayOf(i: number): string {
  return new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
}

// One stored census row per seed, in the stored column shape, one row per day.
function storedRow(seed: DaySeed, i: number): Record<string, unknown> {
  const day = dayOf(i);
  const values: unknown[] = [
    'dc',
    day,
    `${day}T06:00:00.000Z`,
    seed.ok ? 'ok' : 'feed-error',
    seed.version,
    'city class',
    seed.ok ? seed.counts.reduce((a, b) => a + b, 0) : null,
    ...(seed.ok ? seed.counts : seed.counts.map(() => null)),
  ];
  return Object.fromEntries(CENSUS_TABLE.columns.map((c, k) => [c, values[k]]));
}

function engineInput(seeds: readonly DaySeed[]): Parameters<typeof countDrops>[0] {
  return seeds.map((s, i) => {
    const byClass = Object.fromEntries(SEVERITY_ORDER.map((c, k) => [c, s.counts[k]!]));
    return {
      day: dayOf(i),
      status: s.ok ? 'ok' : 'feed-error',
      version: s.version,
      counts: s.ok ? { lead: byClass.lead!, unknown: byClass.unknown! } : null,
    };
  });
}

describe('site count drops (Property 8)', () => {
  it('shows exactly the days of the engine countDrops output, with versions carried through', () => {
    fc.assert(
      fc.property(fc.array(seedArb, { maxLength: 40 }), (seeds) => {
        const rows = seeds.map(storedRow);
        const shown = shapeCities(rows, NOW).body.cities.find((c) => c.key === 'dc')!;
        const expected = countDrops(engineInput(seeds)).map((d) => d.day);
        expect([...shown.countDrops]).toEqual(expected);
      }),
      { numRuns: 100 },
    );
  });

  it('lists the day of a returning version against that version\'s own earlier day', () => {
    const leadAt = SEVERITY_ORDER.indexOf('lead');
    const withLead = (n: number): readonly number[] =>
      SEVERITY_ORDER.map((_, k) => (k === leadAt ? n : 0));
    const sequenceArb = fc
      .tuple(
        fc.integer({ min: 10, max: 40 }),
        fc.integer({ min: 0, max: 40 }),
        fc.constantFrom(...VERSIONS),
        fc.constantFrom(...VERSIONS),
      )
      .filter(([, , first, other]) => first !== other)
      .chain(([base, between, first, other]) =>
        fc
          .integer({ min: 0, max: Math.floor((base * 9 - 1) / 10) })
          .map((after) => ({ base, between, first, other, after })),
      );
    fc.assert(
      fc.property(sequenceArb, ({ base, between, first, other, after }) => {
        const seeds: DaySeed[] = [
          { ok: true, version: first, counts: withLead(base) },
          { ok: true, version: other, counts: withLead(between) },
          { ok: true, version: first, counts: withLead(after) },
        ];
        const shown = shapeCities(seeds.map(storedRow), NOW).body.cities.find((c) => c.key === 'dc')!;
        const expected = countDrops(engineInput(seeds)).map((d) => d.day);
        expect(expected).toContain(dayOf(2));
        expect([...shown.countDrops]).toEqual(expected);
      }),
      { numRuns: 100 },
    );
  });

  it('keeps no copy of the rule in cities.ts', () => {
    const source = readFileSync(new URL('../src/cities.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/function\s+countDrops/);
    expect(source).not.toMatch(/\*\s*0\.9\b|\*\s*9\b/);
    expect(source).toMatch(/import\s*\{[^}]*\bcountDrops\b[^}]*\}\s*from '@aavi\/sources'/);
  });
});
