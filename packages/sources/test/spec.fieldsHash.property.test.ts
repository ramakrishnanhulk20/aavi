// Covers only the schema rule for fieldsHash. It does not cover the fingerprint
// function, the live field read or the ten shipped Spec files.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertValidSpec, SpecError } from '../src/spec.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const EXACT_SHAPE = /^[0-9a-f]{64}$/;

const baseSpec = {
  key: 'testville',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, OH 44000' },
  name: 'Testville water lines',
  publisherPage: 'https://data.example.org/lines',
  dialect: 'arcgis',
  endpoint: 'https://gis.example.org/arcgis/rest/services/Lines/FeatureServer/0',
  locality: { city: 'Testville', state: 'OH', stateFips: '39', placeGeoids: ['3977000'] },
  addressField: 'SERVICE_ADDR',
  addressPattern: 'prefix',
  asOf: { kind: 'none' },
  wholeLine: { field: 'LINE_MATERIAL', classMap: { LEAD: 'lead', COPPER: 'non-lead' } },
};

function accepts(fieldsHash: unknown): boolean {
  try {
    assertValidSpec({ ...baseSpec, fieldsHash });
    return true;
  } catch (error) {
    if (error instanceof SpecError) return false;
    throw error;
  }
}

const hex = fc.constantFrom(...'0123456789abcdef'.split(''));
const hex64 = fc.array(hex, { minLength: 64, maxLength: 64 }).map((c) => c.join(''));

// Near misses sit one edit away from a valid value, so the exact shape is what is under test.
const nearMiss = fc.oneof(
  hex64.map((s) => s.slice(1)),
  hex64.map((s) => `${s}0`),
  hex64.map((s) => s.toUpperCase().replace(/[0-9]/g, 'A')),
  hex64.map((s) => `${s.slice(0, 63)}g`),
  hex64.map((s) => ` ${s}`),
  hex64.map((s) => `${s}\n`),
);

describe('fieldsHash schema rule', () => {
  // Feature: m8-fixes, Property 4: fieldsHash schema acceptance matches its exact shape
  // **Validates: Requirements 1.4**
  it('accepts a string if and only if it is 64 lowercase hex characters', () => {
    fc.assert(
      fc.property(fc.oneof(hex64, nearMiss, fc.string({ maxLength: 80 })), (value) => {
        expect(accepts(value)).toBe(EXACT_SHAPE.test(value));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes, Property 4: fieldsHash schema acceptance matches its exact shape
  // **Validates: Requirements 1.4**
  it('rejects a missing fieldsHash and any value that is not a string', () => {
    expect(() => assertValidSpec({ ...baseSpec })).toThrow(SpecError);
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(hex64)), (value) => {
        expect(accepts(value)).toBe(false);
      }),
    );
  });
});
