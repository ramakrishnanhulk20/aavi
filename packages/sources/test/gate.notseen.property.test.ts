// Does not cover the value lines, the unlisted and blank marks, the printed text, or the live servers.
// It checks only which class map keys scanValues reports as not seen.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { scanValues } from '../scripts/gate.js';
import { engineKeyFor } from '../src/classify.js';
import type { Class, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const CLASSES: Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
const FIELDS = ['W', 'U', 'H'] as const;

const KEY_POOL = ['A', 'B', 'C', 'a', 'Lead', 'Non Lead', '1', '2', '10', 'x y'];

const classMap = fc
  .uniqueArray(fc.constantFrom(...KEY_POOL), { maxLength: 6 })
  .chain((keys) =>
    fc
      .array(fc.constantFrom(...CLASSES), { minLength: keys.length, maxLength: keys.length })
      .map((classes) => Object.fromEntries(keys.map((k, i) => [k, classes[i] as Class]))),
  );

const rawValue = fc.oneof(
  fc.constantFrom(...KEY_POOL),
  fc.constantFrom(...KEY_POOL).map((k) => `  ${k}\t`),
  fc.constantFrom(...KEY_POOL).map((k) => k.toLowerCase()),
  fc.constantFrom(...KEY_POOL).map((k) => `${k}\u00a0`),
  fc.constantFrom(1, 2, 10, 3, 0),
  fc.constantFrom('', '   ', 'zzz', 'Err:508'),
  fc.constant(null),
);

const group = fc.record({
  values: fc
    .record({ W: rawValue, U: rawValue, H: rawValue })
    .chain((full) =>
      fc.subarray([...FIELDS]).map((drop) => {
        const out: Record<string, unknown> = { ...full };
        for (const f of drop) delete out[f];
        return out;
      }),
    ),
  n: fc.integer({ min: 0, max: 50 }),
});

function buildSpec(w: Record<string, Class>, u: Record<string, Class>, h: Record<string, Class>): SourceSpec {
  return {
    key: 'zznotseen',
    name: 'Fixture Water Department',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: 'https://notseen-fixture.example/lead',
    dialect: 'arcgis',
    endpoint: 'https://notseen-fixture.example/arcgis/rest/services/Lines/FeatureServer/0',
    locality: { city: 'Fixtureville', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
    addressField: 'ADDR',
    addressPattern: 'prefix',
    asOf: { kind: 'none' },
    wholeLine: { field: 'W', classMap: w },
    utilitySide: { official: { field: 'U', classMap: u } },
    homeSide: { raiseOnly: [{ field: 'H', classMap: h }] },
  } as unknown as SourceSpec;
}

describe('gate not-seen lines', () => {
  it('Property 4: Not-seen marks exactly the class map keys no row holds', () => {
    // Feature: city-gate, Property 4: Not-seen marks exactly the class map keys no row holds
    // **Validates: Requirements 4.8, 4.9, 15.4**
    fc.assert(
      fc.property(classMap, classMap, classMap, fc.array(group, { maxLength: 12 }), (w, u, h, groups) => {
        const maps: Record<string, Record<string, Class>> = { W: w, U: u, H: h };
        const result = scanValues(groups, buildSpec(w, u, h));
        expect(typeof result).not.toBe('string');
        if (typeof result === 'string') return;

        const expected: string[] = [];
        for (const field of FIELDS) {
          const held = new Set<string>();
          for (const g of groups) {
            const key = engineKeyFor(Object.hasOwn(g.values, field) ? g.values[field] : null);
            if (key !== null) held.add(key);
          }
          for (const key of Object.keys(maps[field] as object)) {
            if (!held.has(key)) expected.push(`${field}|${key}`);
          }
        }
        const actual = result.unused.map((line) => `${line.field}|${line.key}`);
        expect(actual).toHaveLength(new Set(actual).size);
        expect([...actual].sort()).toEqual([...expected].sort());
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
