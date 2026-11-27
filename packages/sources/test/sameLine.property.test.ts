// Does not cover the Geocoder call, the match count check or the Where_Clause. It checks sameLine on its own.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { sameLine } from '../src/address.js';
import { addressTextPair } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Property 8: sameLine is true exactly when the four steps make the two texts equal.
// **Validates: Requirements 18.1, 18.2, 18.3, 22.2**

// The four steps written out again here, so the test does not lean on the code under test.
const reference = (s: string): string => s.toUpperCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();

const textUnit = fc.constantFrom(...[...'abcXYZ019 ,\t\n.-']);
const text = fc.string({ unit: textUnit, maxLength: 24 });

describe('Property 8: sameLine', () => {
  it('is true exactly when the folded texts are equal', () => {
    fc.assert(
      fc.property(text, text, (a, b) => {
        expect(sameLine(a, b)).toBe(reference(a) === reference(b));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('is true for a text against a copy with case, commas and white space changed', () => {
    fc.assert(
      fc.property(text, fc.boolean(), fc.constantFrom(' ', '  ', '\t', ' \n '), (a, lower, gap) => {
        const copy = ` ${(lower ? a.toLowerCase() : a).replace(/,/g, ' ').replace(/ /g, gap)} `;
        expect(sameLine(a, copy)).toBe(true);
        expect(sameLine(copy, a)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('is true for a folded copy of the Geocoder line and false for a word, letter or digit change', () => {
    fc.assert(
      fc.property(addressTextPair, (pair) => {
        expect(sameLine(pair.typed, pair.matched)).toBe(pair.folded);
        expect(sameLine(pair.matched, pair.typed)).toBe(pair.folded);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
