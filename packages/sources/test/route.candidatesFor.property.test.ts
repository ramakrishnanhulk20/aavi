// Does not cover: specs that declare both placeGeoids and countyGeoids, names (never compared), or what happens to the candidates afterwards.
// Feature: public-routes, Property 1: Candidates never cross a state or locality boundary
// Validates: Requirements 4.2, 4.3, 4.4, 4.5, 29.1
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { candidatesFor } from '../src/route.js';
import type { GeoCodes, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Small code pools so states, counties and places collide often.
const state = fc.constantFrom('01', '06', '36', '42');
const county = fc.constantFrom('001', '003', '101');
const place = fc.constantFrom('0100', '0200', '0300');

const geo: fc.Arbitrary<GeoCodes> = fc
  .record({ stateFips: state, county, place: fc.option(place, { nil: null }) })
  .map(({ stateFips, county: c, place: p }) => ({
    stateFips,
    countyGeoid: stateFips + c,
    placeGeoid: p === null ? null : stateFips + p,
  }));

const codeLists = fc.oneof(
  fc.constant({}),
  fc.uniqueArray(fc.tuple(state, place), { maxLength: 3, selector: ([s, p]) => s + p }).map((l) => ({ placeGeoids: l.map(([s, p]) => s + p) })),
  fc.uniqueArray(fc.tuple(state, county), { maxLength: 3, selector: ([s, c]) => s + c }).map((l) => ({ countyGeoids: l.map(([s, c]) => s + c) })),
);

const specList: fc.Arbitrary<SourceSpec[]> = fc
  .array(fc.tuple(state, codeLists), { maxLength: 8 })
  .map((items) =>
    items.map(([stateFips, lists], i) => ({
      key: `spec${i}`,
      order: i + 1,
      locality: { state: 'XX', stateFips, ...lists },
    }) as unknown as SourceSpec),
  );

function claims(spec: SourceSpec, g: GeoCodes): boolean {
  const loc = spec.locality;
  if (loc.stateFips !== g.stateFips) return false;
  if (loc.placeGeoids !== undefined) return g.placeGeoid !== null && loc.placeGeoids.includes(g.placeGeoid);
  if (loc.countyGeoids !== undefined) return loc.countyGeoids.includes(g.countyGeoid);
  return true;
}

describe('candidatesFor', () => {
  it('Feature: public-routes, Property 1: never crosses a state or list, and keeps registry order', () => {
    fc.assert(
      fc.property(geo, specList, (g, specs) => {
        const out = candidatesFor(g, specs);
        const positions = out.map((s) => specs.indexOf(s));

        // Every result is one of the input specs, with no repeats, in input order.
        expect(positions.every((p) => p >= 0)).toBe(true);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
        expect(new Set(positions).size).toBe(positions.length);

        for (const s of out) {
          expect(s.locality.stateFips).toBe(g.stateFips);
          if (s.locality.placeGeoids !== undefined) {
            expect(g.placeGeoid).not.toBeNull();
            expect(s.locality.placeGeoids).toContain(g.placeGeoid);
          } else if (s.locality.countyGeoids !== undefined) {
            expect(s.locality.countyGeoids).toContain(g.countyGeoid);
          }
        }

        // Nothing that claims the point is dropped.
        expect(out).toEqual(specs.filter((s) => claims(s, g)));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Feature: public-routes, Property 1: no geography gives no candidates', () => {
    fc.assert(
      fc.property(specList, (specs) => {
        expect(candidatesFor(null, specs)).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
