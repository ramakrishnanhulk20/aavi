// Covers only the schema rule for fractionField and unitField. It does not cover how
// the fields change the row address, the unit verdict or the shipped Pittsburgh file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertValidSpec, SpecError } from '../src/spec.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
const RESERVED = ['n', 'N'];
const MAX_STRING = 2048;

const USED = ['ADDR_LINE', 'HOUSE_NO', 'CITY_X', 'ZIP_X', 'DATE_X', 'STATUS_X'];

const splitSpec = {
  key: 'testville',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, OH 44000' },
  name: 'Testville parcels',
  publisherPage: 'https://data.example.org/parcels',
  dialect: 'arcgis',
  endpoint: 'https://gis.example.org/arcgis/rest/services/Parcels/FeatureServer/0',
  locality: { city: 'Testville', state: 'OH', stateFips: '39', placeGeoids: ['3977000'] },
  addressField: 'ADDR_LINE',
  houseNumberField: 'HOUSE_NO',
  addressPattern: 'split',
  cityField: 'CITY_X',
  zipField: 'ZIP_X',
  asOf: { kind: 'row-field', field: 'DATE_X' },
  fieldsHash: '0'.repeat(64),
  wholeLine: { field: 'STATUS_X', classMap: { LEAD: 'lead', COPPER: 'non-lead' } },
};

function accepts(extra: Record<string, unknown>): boolean {
  try {
    assertValidSpec({ ...splitSpec, ...extra });
    return true;
  } catch (error) {
    if (error instanceof SpecError) return false;
    throw error;
  }
}

function isDeclarable(name: string): boolean {
  return name.length >= 1 && name.length <= MAX_STRING && IDENTIFIER.test(name) && !RESERVED.includes(name);
}

const identifierLike = fc
  .tuple(
    fc.constantFrom(...'abcXYZ'.split('')),
    fc.array(fc.constantFrom(...'abcXYZ019_'.split('')), { maxLength: 12 }),
  )
  .map(([first, rest]) => `${first}${rest.join('')}`);

const candidate = fc
  .oneof(
    identifierLike,
    fc.constantFrom('n', 'N', '', '1abc', '_x', 'a b', 'a-b', 'a"b', 'a;b', "a'b", 'a.b', 'a\nb'),
    fc.string({ maxLength: 20 }),
  )
  .filter((name) => !USED.includes(name));

describe('fractionField and unitField schema rule', () => {
  for (const field of ['fractionField', 'unitField'] as const) {
    // Feature: m8-fixes, Property 10: fractionField and unitField follow the same identifier rule
    // **Validates: Requirements 3.1**
    it(`${field} is accepted if and only if it is a plain field name`, () => {
      fc.assert(
        fc.property(candidate, (name) => {
          expect(accepts({ [field]: name })).toBe(isDeclarable(name));
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    // Feature: m8-fixes, Property 10: fractionField and unitField follow the same identifier rule
    // **Validates: Requirements 3.1**
    it(`${field} must not repeat a field the spec already reads`, () => {
      for (const used of USED) expect(accepts({ [field]: used })).toBe(false);
    });

    // Feature: m8-fixes, Property 10: fractionField and unitField follow the same identifier rule
    // **Validates: Requirements 3.1**
    it(`${field} rejects a value that is not a string`, () => {
      fc.assert(
        fc.property(fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string())), (value) => {
          expect(accepts({ [field]: value })).toBe(false);
        }),
      );
    });
  }

  // Feature: m8-fixes, Property 10: fractionField and unitField follow the same identifier rule
  // **Validates: Requirements 3.1**
  it('the two fields may be set together but not to the same name', () => {
    expect(accepts({ fractionField: 'FRAC_X', unitField: 'UNIT_X' })).toBe(true);
    expect(accepts({ fractionField: 'SAME_X', unitField: 'SAME_X' })).toBe(false);
  });
});
