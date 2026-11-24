// Does not cover the Geocoder call or how the lookup uses the address.
// Does not cover the sample path, only the shared row address function.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { rowAddress } from '../src/address.js';
import type { SourceSpec } from '../src/types.js';
import { wideSourceSpec, trimmedWhitespace } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const EDGE = /^[ \t\r\n]+|[ \t\r\n]+$/g;
const referenceTrim = (s: string): string => s.replace(EDGE, '');

const withPattern = (spec: SourceSpec, pattern: SourceSpec['addressPattern']): SourceSpec => {
  const { houseNumberField: _drop, ...rest } = spec;
  return pattern === 'split'
    ? { ...rest, addressPattern: pattern, houseNumberField: `${spec.addressField}Num` }
    : { ...rest, addressPattern: pattern };
};

const text = fc.string({ maxLength: 20 });
const nonText = fc.constantFrom<unknown>(undefined, null, 7, 0, true, {}, [], ['12']);

describe('Property 15: The row address joins the trimmed number and street', () => {
  it('Feature: ckan-pittsburgh, Property 15: The row address joins the trimmed number and street (split)', () => {
    // **Validates: Requirements 8.1, 8.2, 8.8**
    fc.assert(
      fc.property(
        wideSourceSpec,
        text,
        text,
        trimmedWhitespace,
        trimmedWhitespace,
        trimmedWhitespace,
        trimmedWhitespace,
        (base, number, street, a, b, c, d) => {
          const spec = withPattern(base, 'split');
          const nf = spec.houseNumberField as string;
          const plain = rowAddress(spec, { [nf]: number, [spec.addressField]: street });
          const padded = rowAddress(spec, { [nf]: a + number + b, [spec.addressField]: c + street + d });
          const n = referenceTrim(number);
          const s = referenceTrim(street);
          const expected = n === '' || s === '' ? null : `${n} ${s}`;
          expect(plain).toBe(expected);
          expect(padded).toBe(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Feature: ckan-pittsburgh, Property 15: The row address joins the trimmed number and street (empty or non-text part)', () => {
    // **Validates: Requirements 8.1, 8.2, 8.8**
    fc.assert(
      fc.property(
        wideSourceSpec,
        fc.oneof(nonText, trimmedWhitespace),
        text,
        fc.boolean(),
        (base, bad, good, badIsNumber) => {
          const spec = withPattern(base, 'split');
          const nf = spec.houseNumberField as string;
          const row = badIsNumber
            ? { [nf]: bad, [spec.addressField]: good }
            : { [nf]: good, [spec.addressField]: bad };
          expect(rowAddress(spec, row)).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Feature: ckan-pittsburgh, Property 15: The row address joins the trimmed number and street (missing fields)', () => {
    // **Validates: Requirements 8.1, 8.2, 8.8**
    fc.assert(
      fc.property(wideSourceSpec, text, (base, value) => {
        const spec = withPattern(base, 'split');
        expect(rowAddress(spec, { [spec.addressField]: value })).toBeNull();
        expect(rowAddress(spec, { [spec.houseNumberField as string]: value })).toBeNull();
        expect(rowAddress(spec, {})).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Feature: ckan-pittsburgh, Property 15: The row address joins the trimmed number and street (prefix and spaced)', () => {
    // **Validates: Requirements 8.1, 8.2, 8.8**
    fc.assert(
      fc.property(
        wideSourceSpec,
        fc.constantFrom<'prefix' | 'spaced'>('prefix', 'spaced'),
        fc.oneof(text, nonText),
        (base, pattern, value) => {
          const spec = withPattern(base, pattern);
          const got = rowAddress(spec, { [spec.addressField]: value });
          const expected = typeof value === 'string' && value.length > 0 ? value : null;
          expect(got).toBe(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
