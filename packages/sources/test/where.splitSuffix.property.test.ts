// Does not cover the end-to-end "123A" keep case (confirm.suffixDiffers.test.ts), the prefix and spaced patterns,
// or how the local comparison reads the row's suffix. Every address is generated at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { asciiUpper, splitMatched } from '../src/address.js';
import type { HomeKey } from '../src/address.js';
import { filterStyle } from '../src/dialects/ckan.js';
import type { SourceSpec } from '../src/types.js';
import { buildCandidateWhere, BARE_STYLE } from '../src/where.js';
import { houseNumber, wideSourceSpec, zipCode } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { wholeWordClause } from './helpers/likeOracle.js';

const FRACTION_COLUMN = 'FRACTION_COLUMN_UNDER_TEST';
const DIRECTION_LETTERS = new Set(['N', 'S', 'E', 'W']);

const splitSpec = wideSourceSpec
  .filter((s) => s.addressPattern === 'split' && s.houseNumberField !== undefined)
  .map((s): SourceSpec => ({ ...s, fractionField: FRACTION_COLUMN }));

const letter = fc
  .constantFrom(...'ABCDFGHIJKLMNOPQRTUVXYZabcdfghijklmnopqrtuvxyz'.split(''))
  .filter((l) => !DIRECTION_LETTERS.has(l.toUpperCase()));
const word = fc.stringMatching(/^[A-Z]{2,10}$/);
// The punctuation mark keeps the street from being a direction or a street type, so the street is its own core word.
const streetWord = fc.stringMatching(/^[A-Z]{2,6}[.'-][A-Z]{1,5}$/);

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

// The split filter written out from the parts, with no suffix clause and no fraction column.
function expectedSplit(spec: SourceSpec, digits: string, street: string, zip: string, town: string): string | null {
  const ckan = spec.dialect === 'ckan';
  const col = ckan ? filterStyle(spec).column : (f: string): string => f;
  const refused = (t: string): boolean => ckan && t.includes('--');
  if (spec.exclude !== undefined && refused(spec.exclude.value)) return null;
  let text = `${col(spec.houseNumberField as string)} = ${quoted(digits)} AND ${wholeWordClause(col(spec.addressField), '', street.replaceAll("'", "''"))}`;
  if (spec.exclude !== undefined) {
    const f = col(spec.exclude.field);
    text += ` AND (${f} IS NULL OR ${f} <> ${quoted(spec.exclude.value)})`;
  }
  if (spec.cityField !== undefined) text += ` AND UPPER(${col(spec.cityField)}) = ${quoted(town)}`;
  if (spec.zipField !== undefined) text += ` AND ${col(spec.zipField)} = ${quoted(zip)}`;
  return text;
}

describe('the split filter for a home written with a joined letter', () => {
  // Feature: m8-fixes-2, Property 18: A home written with a joined letter asks the split filter for its digits only
  // **Validates: Requirements 19.8, 19.9, 19.14**
  it('Property 18: the built filter text for "<digits><letter>" equals the text for the plain digits and never names the fraction column', () => {
    fc.assert(
      fc.property(splitSpec, houseNumber, letter, streetWord, zipCode, word, (spec, digits, l, street, zip, town) => {
        const matchedAddress = `${digits}${l} ${street}, ${town}, XX, ${zip}`;
        const key = splitMatched({
          matchedAddress,
          addressComponents: { streetName: street, zip, city: town },
          geo: null,
          point: null,
        }) as HomeKey;
        expect(key).not.toBeNull();

        const style = spec.dialect === 'ckan' ? filterStyle(spec) : BARE_STYLE;
        const where = buildCandidateWhere(spec, key, style);
        const expected = expectedSplit(spec, digits, asciiUpper(street), zip, asciiUpper(town));

        expect(where).toBe(expected);
        if (where === null) return;
        expect(where).not.toContain(FRACTION_COLUMN);
        expect(where).not.toContain(quoted(`${digits}${l}`));
        expect(where).not.toContain(quoted(`${digits}${asciiUpper(l)}`));
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
