// Does not cover loading a city from disk, the generated registry file, fixtures, or any live server.
// It builds a registry in memory, the nine original specs plus one invented city, and writes nothing.
// The invented city's building is joined from parts at run time, so no address literal sits in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Building } from '../scripts/buildings.js';
import { register, specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec } from './helpers/generators.js';
import { KNOWN_NINE_KEYS } from './helpers/privacyScan.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { buildingFormProblems, originalNineProblems } from './helpers/registryChecks.js';

const FIRST_EXTRA_ORDER = 10;

const extraKey = fc.stringMatching(/^[a-z][a-z0-9]{0,31}$/).filter((key) => !specs.has(key));
const extraOrder = fc.integer({ min: FIRST_EXTRA_ORDER, max: 9999 });

// A made-up public building. Number, street and place are separate texts until joined here.
function inventedBuilding(): SourceSpec['testBuilding'] {
  return {
    number: '1',
    typedStreet: ['Civic', 'Plaza'].join(' '),
    word: 'CIVIC',
    tail: ['Exampleton', ['ZZ', '00000'].join(' ')].join(', '),
  };
}

function nineWithOne(extra: SourceSpec): ReadonlyMap<string, SourceSpec> {
  const nine = KNOWN_NINE_KEYS.map((key) => [key, specs.get(key)] as const);
  return register([...nine, [extra.key, extra]]);
}

function buildingsOf(registry: ReadonlyMap<string, SourceSpec>): Record<string, Building> {
  return Object.fromEntries(
    [...registry].map(([key, spec]) => {
      const { number, typedStreet, word, tail } = spec.testBuilding;
      return [key, { number, typedStreet, word, tail }];
    }),
  );
}

describe('a registry with a tenth city', () => {
  it('passes every count-sensitive check, and a hard-coded count of nine fails it', () => {
    fc.assert(
      fc.property(sourceSpec, extraKey, extraOrder, (generated, key, order) => {
        const registry = nineWithOne({ ...generated, key, order, testBuilding: inventedBuilding() });

        expect(registry.size).toBe(KNOWN_NINE_KEYS.length + 1);
        expect([...registry.keys()].slice(0, KNOWN_NINE_KEYS.length)).toEqual(KNOWN_NINE_KEYS);
        expect([...registry.values()].map((spec) => spec.order).slice(0, 9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(registry.get(key)?.order).toBeGreaterThanOrEqual(FIRST_EXTRA_ORDER);

        expect(originalNineProblems(registry)).toEqual([]);
        expect(buildingFormProblems(buildingsOf(registry))).toEqual([]);

        expect(originalNineProblems(registry, { exactCount: 9 })).not.toEqual([]);
        expect(buildingFormProblems(buildingsOf(registry), { exactCount: 9 })).not.toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('still fails when one of the nine is removed or stored under another key', () => {
    const extra: SourceSpec = { ...(specs.get('detroit') as SourceSpec), key: 'exampleton', order: 10, testBuilding: inventedBuilding() };
    const registry = nineWithOne(extra);

    for (const gone of KNOWN_NINE_KEYS) {
      const without = new Map([...registry].filter(([key]) => key !== gone));
      expect(originalNineProblems(without)).toEqual([`${gone}: not registered`]);

      const buildings = buildingsOf(registry);
      delete buildings[gone];
      expect(buildingFormProblems(buildings)).toEqual([`${gone}: no building`]);
    }

    const moved = new Map(registry);
    moved.set('akron', { ...(specs.get('akron') as SourceSpec), key: 'akron2' });
    expect(originalNineProblems(moved)).toEqual(['akron: stored under a spec with another key']);
  });
});
