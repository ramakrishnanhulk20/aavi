// Does not cover the unit field, the Geocoder call, or the where clause. It covers only
// how rowAddress places a fraction in a split-pattern row address.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rowAddress } from '../src/address.js';
import type { SourceSpec } from '../src/types.js';
import { trimmedWhitespace, wideSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const EDGE = /^[ \t\r\n]+|[ \t\r\n]+$/g;
const referenceTrim = (s: string): string => s.replace(EDGE, '');

const splitWithFraction = (base: SourceSpec): SourceSpec => {
  const { houseNumberField: _drop, ...rest } = base;
  return {
    ...rest,
    addressPattern: 'split',
    houseNumberField: `${base.addressField}Num`,
    fractionField: `${base.addressField}Frac`,
  };
};

const text = fc.string({ maxLength: 20 });
const missingOrBlank = fc.oneof(fc.constant(undefined), fc.constant(null), trimmedWhitespace);

describe('rowAddress with a fraction', () => {
  // Feature: m8-fixes, Property 11: Row address with a fraction inserts it between the number and the street
  // **Validates: Requirements 3.3**
  it('puts a non-blank trimmed fraction between the trimmed number and the trimmed street', () => {
    fc.assert(
      fc.property(
        wideSourceSpec,
        text,
        text,
        text,
        trimmedWhitespace,
        trimmedWhitespace,
        (base, number, fraction, street, pad, padEnd) => {
          const spec = splitWithFraction(base);
          const n = referenceTrim(number);
          const f = referenceTrim(fraction);
          const s = referenceTrim(street);
          const got = rowAddress(spec, {
            [spec.houseNumberField as string]: number,
            [spec.fractionField as string]: pad + fraction + padEnd,
            [spec.addressField]: street,
          });
          if (n === '' || s === '') expect(got).toBeNull();
          else expect(got).toBe(f === '' ? `${n} ${s}` : `${n} ${f} ${s}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes, Property 11: Row address with a fraction inserts it between the number and the street
  // **Validates: Requirements 3.3**
  it('keeps the two-part address when the fraction column is blank, empty or absent', () => {
    fc.assert(
      fc.property(wideSourceSpec, text, text, missingOrBlank, (base, number, street, blank) => {
        const spec = splitWithFraction(base);
        const n = referenceTrim(number);
        const s = referenceTrim(street);
        const row: Record<string, unknown> = {
          [spec.houseNumberField as string]: number,
          [spec.addressField]: street,
        };
        if (blank !== undefined) row[spec.fractionField as string] = blank;
        expect(rowAddress(spec, row)).toBe(n === '' || s === '' ? null : `${n} ${s}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes, Property 11: Row address with a fraction inserts it between the number and the street
  // **Validates: Requirements 3.3**
  it('a 414 1/2 parcel does not read as 414', () => {
    const spec = wideSpecExample();
    const half = rowAddress(spec, { HOUSE: '414', FRAC: HALF_FRACTION, ADDR: 'GRANT ST' });
    const plain = rowAddress(spec, { HOUSE: '414', FRAC: '', ADDR: 'GRANT ST' });
    expect(half).toBe(['414', HALF_FRACTION, 'GRANT ST'].join(' '));
    expect(plain).toBe('414 GRANT ST');
  });
});

const HALF_FRACTION = ['1', '2'].join('/');

function wideSpecExample(): SourceSpec {
  return {
    key: 'example',
    name: 'Example',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    publisherPage: 'https://example.org/',
    dialect: 'arcgis',
    endpoint: 'https://example.org/FeatureServer/0',
    locality: { state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
    addressField: 'ADDR',
    houseNumberField: 'HOUSE',
    fractionField: 'FRAC',
    addressPattern: 'split',
    asOf: { kind: 'none' },
    fieldsHash: '0'.repeat(64),
  } as SourceSpec;
}
