// Covers only the validator's testBuilding rules and the path of the first failure.
// It does not cover how the building is used to record or prove a city, the shipped city files or any network call.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertValidSpec, SpecError } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { testBuildingArb, wideSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Loose = Record<string, unknown>;
type Building = SourceSpec['testBuilding'];

const FIELDS = ['number', 'typedStreet', 'word', 'tail'] as const;
const LETTERS = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'];

function rejection(spec: unknown): SpecError | null {
  try {
    assertValidSpec(spec);
    return null;
  } catch (error) {
    if (error instanceof SpecError) return error;
    throw error;
  }
}

const withBuilding = (spec: SourceSpec, building: unknown): Loose => ({
  ...(spec as unknown as Loose),
  testBuilding: building,
});

const withField = (spec: SourceSpec, building: Building, field: string, value: unknown): Loose =>
  withBuilding(spec, { ...building, [field]: value });

const textField = fc.constantFrom(...FIELDS.filter((f) => f !== 'number'));
const anyField = fc.constantFrom(...FIELDS);
const letters = (min: number, max: number): fc.Arbitrary<string> =>
  fc.string({ unit: fc.constantFrom(...LETTERS), minLength: min, maxLength: max });

// The text rules run before the digit rule, so a bad character in `number` still reports testBuilding.number.
const FORBIDDEN = ['"', '\\', '<', '>', '{', '}', '\n', '\r', '\u0000', '\u0007', '\t', '\u001f', '\u007f'];
const NON_PRINTABLE = ['\u00e9', '\u2028', '\u00a0', '\u0131', '\u201c', '\u{1F600}', '\u0080'];

function spliceIn(base: string, mark: string, at: number): string {
  const i = at % (base.length + 1);
  return base.slice(0, i) + mark + base.slice(i);
}

describe('testBuilding validation', () => {
  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 10.6**
  it('accepts a building made of one to six digits and three printable texts', () => {
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, (spec, building) => {
        expect(rejection(withBuilding(spec, building))).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 10.6**
  it('accepts text of exactly 64 characters and a number of six digits', () => {
    fc.assert(
      fc.property(wideSourceSpec, textField, letters(64, 64), (spec, field, text) => {
        const building = { number: '999999', typedStreet: 'Main St', word: 'Main', tail: 'Town' };
        expect(rejection(withField(spec, building, field, text))).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.7**
  it('rejects a missing building at testBuilding', () => {
    fc.assert(
      fc.property(wideSourceSpec, (spec) => {
        const copy = { ...(spec as unknown as Loose) };
        delete copy.testBuilding;
        expect(rejection(copy)?.field).toBe('testBuilding');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.7**
  it('rejects a building that is not an object at testBuilding', () => {
    const notObject = fc.oneof(
      fc.string(),
      fc.double(),
      fc.boolean(),
      fc.constant(null),
      fc.constant(undefined),
      fc.array(fc.string(), { maxLength: 4 }),
    );
    fc.assert(
      fc.property(wideSourceSpec, notObject, (spec, value) => {
        expect(rejection(withBuilding(spec, value))?.field).toBe('testBuilding');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.7**
  it('rejects a missing field at testBuilding.<field>', () => {
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, anyField, (spec, building, field) => {
        const copy: Loose = { ...building };
        delete copy[field];
        expect(rejection(withBuilding(spec, copy))?.field).toBe(`testBuilding.${field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.7**
  it('rejects an extra field at testBuilding.<extra>', () => {
    const extraName = fc
      .string({ unit: fc.constantFrom(...LETTERS), minLength: 1, maxLength: 12 })
      .filter((name) => !(FIELDS as readonly string[]).includes(name));
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, extraName, fc.string({ maxLength: 8 }), (spec, building, name, value) => {
        expect(rejection(withField(spec, building, name, value))?.field).toBe(`testBuilding.${name}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.2, 5.7**
  it('rejects a value that is not text at testBuilding.<field>', () => {
    const notText = fc.oneof(
      fc.integer(),
      fc.double(),
      fc.boolean(),
      fc.constant(null),
      fc.constant(undefined),
      fc.array(fc.string(), { maxLength: 3 }),
      fc.record({ a: fc.string() }),
    );
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, anyField, notText, (spec, building, field, value) => {
        expect(rejection(withField(spec, building, field, value))?.field).toBe(`testBuilding.${field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.2, 5.7**
  it('rejects empty text at testBuilding.<field>', () => {
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, anyField, (spec, building, field) => {
        expect(rejection(withField(spec, building, field, ''))?.field).toBe(`testBuilding.${field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.3, 5.7**
  it('rejects text over 64 characters at testBuilding.<field>', () => {
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, anyField, letters(65, 200), (spec, building, field, text) => {
        expect(rejection(withField(spec, building, field, text))?.field).toBe(`testBuilding.${field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.4, 5.7**
  it('rejects non-printable text at testBuilding.<field>', () => {
    fc.assert(
      fc.property(
        wideSourceSpec,
        testBuildingArb,
        anyField,
        fc.constantFrom(...NON_PRINTABLE),
        fc.nat(),
        (spec, building, field, mark, at) => {
          const text = spliceIn(building[field], mark, at);
          expect(rejection(withField(spec, building, field, text))?.field).toBe(`testBuilding.${field}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.5, 5.7**
  it('rejects a forbidden character at testBuilding.<field>', () => {
    fc.assert(
      fc.property(
        wideSourceSpec,
        testBuildingArb,
        anyField,
        fc.constantFrom(...FORBIDDEN),
        fc.nat(),
        (spec, building, field, mark, at) => {
          const text = spliceIn(building[field], mark, at);
          expect(rejection(withField(spec, building, field, text))?.field).toBe(`testBuilding.${field}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.5, 5.7**
  it('rejects a forbidden character even when it stands alone', () => {
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, textField, fc.constantFrom(...FORBIDDEN), (spec, building, field, mark) => {
        expect(rejection(withField(spec, building, field, mark))?.field).toBe(`testBuilding.${field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: city-as-data, Property 10: Test building field validation is total and correct
  // **Validates: Requirements 5.1, 5.7, 10.6**
  it('rejects a number that is not one to six digits at testBuilding.number', () => {
    const badNumber = fc.oneof(
      fc.stringMatching(/^[0-9]{7,12}$/),
      fc.string({ unit: fc.constantFrom(...LETTERS), minLength: 1, maxLength: 8 }),
      fc.constantFrom('-5', '1.5', '12 3', '12a', ' 12', '12 ', '+7', '1e3', '0x1F'),
      fc.tuple(fc.stringMatching(/^[0-9]{1,5}$/), fc.constantFrom(...LETTERS)).map(([d, c]) => d + c),
    );
    fc.assert(
      fc.property(wideSourceSpec, testBuildingArb, badNumber, (spec, building, value) => {
        expect(rejection(withField(spec, building, 'number', value))?.field).toBe('testBuilding.number');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
