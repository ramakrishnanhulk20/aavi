// Does not cover failure paths, the Answer's other fields or recorded fixtures.
// Tests the ranking in overallClass and which candidate supplies the raw triple.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classifyRecord, overallClass, SEVERITY_ORDER } from '../src/classify.js';
import { lookup } from '../src/lookup.js';
import { detroitSpec } from '../src/spec.js';
import type { Class } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word } from './helpers/generators.js';
import { RUNS } from './helpers/propertyConfig.js';

const classArb = fc.constantFrom<Class>(...SEVERITY_ORDER);

describe('overallClass', () => {
  // Feature: core-slice, Property 3: Overall class is the most severe member
  // **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 15.2**
  it('Property 3: Overall class is the most severe member', () => {
    fc.assert(
      fc.property(
        fc.array(classArb, { minLength: 1, maxLength: 100 }),
        fc.infiniteStream(fc.nat()),
        (classes, randoms) => {
          const result = overallClass(classes);
          const expected = SEVERITY_ORDER.find((c) => classes.includes(c));
          expect(result).toBe(expected);

          const shuffled = [...classes];
          const it = randoms[Symbol.iterator]();
          for (let i = shuffled.length - 1; i > 0; i--) {
            const j = (it.next().value as number) % (i + 1);
            [shuffled[i], shuffled[j]] = [shuffled[j] as Class, shuffled[i] as Class];
          }
          expect(overallClass(shuffled)).toBe(result);
        },
      ),
      { numRuns: RUNS },
    );
  });
});

describe('lookup raw triple', () => {
  const spec = detroitSpec;
  const utilityField = spec.utilitySide?.field ?? 'UTILITY_SIDE_MISSING';
  const homeField = spec.homeSide?.field ?? 'HOME_SIDE_MISSING';
  const raw = fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom(...Object.keys(spec.wholeLine.classMap)) },
    { weight: 2, arbitrary: fc.string({ maxLength: 12 }) },
    { weight: 1, arbitrary: fc.integer({ min: -1000, max: 1000 }) },
    { weight: 1, arbitrary: fc.constant(null) },
  );
  // A field may also be absent from the Feed row, which must come out as null.
  const maybeRaw = fc.oneof({ weight: 5, arbitrary: raw }, { weight: 1, arbitrary: fc.constant(undefined) });
  const rowArb = fc.record({
    address: fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`),
    whole: maybeRaw,
    utility: maybeRaw,
    home: maybeRaw,
  });

  // Feature: core-slice, Property 4: The raw triple comes from one candidate, the first with the overall class
  // **Validates: Requirements 4.5, 9.6**
  it('Property 4: The raw triple comes from one candidate, the first with the overall class', async () => {
    await fc.assert(
      fc.asyncProperty(
        geocoderMatch,
        fc.string({ minLength: 1, maxLength: 30 }).filter((s) => s.trim().length > 0),
        fc.array(rowArb, { minLength: 1, maxLength: 5 }),
        async (match, typed, rows) => {
          const attributes = rows.map((r) => {
            const a: Record<string, unknown> = { [spec.addressField]: r.address };
            if (r.whole !== undefined) a[spec.wholeLine.field] = r.whole;
            if (r.utility !== undefined) a[utilityField] = r.utility;
            if (r.home !== undefined) a[homeField] = r.home;
            return a;
          });
          const run = async () => {
            const fake = createFakeFetch((url) =>
              url.hostname === 'geocoding.geo.census.gov'
                ? { json: { result: { addressMatches: [match] } } }
                : { json: { features: attributes.map((a) => ({ attributes: a })) } },
            );
            return lookup(spec, typed, { fetch: fake.fetch });
          };

          const first = await run();
          expect(first.state).toBe('answer');
          if (first.state !== 'answer') return;

          const results = attributes.map((a) => classifyRecord(a, spec));
          const classes = results.map((r) => r.overall);
          const overall = overallClass(classes);
          const pick = results[classes.indexOf(overall)];
          if (pick === undefined) throw new Error('no record carries the overall class');

          expect(first.class).toBe(overall);
          expect(first.wholeLine).toEqual(pick.wholeLine);
          expect(first.utilitySide).toEqual(pick.utilitySide);
          expect(first.homeSide).toEqual(pick.homeSide);
          expect(first.recordCount).toBe(rows.length);

          const second = await run();
          expect(second).toEqual(first);
        },
      ),
      { numRuns: RUNS },
    );
  });
});
