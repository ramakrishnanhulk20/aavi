// Does not cover the counting of shapes inside runAccuracy, the report text, the verdict, or any network call.
// It checks classifyShape and choicesDifferOnlyByLocality alone, on text built at run time from parts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ADDRESS_SHAPES, choicesDifferOnlyByLocality, classifyShape } from '../scripts/accuracy.js';
import { addressText, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const UNIT_READ = /\b(APT|UNIT|STE|REAR|BLDG)\b/i;

// The expected shape, written as a plain ordered list of tests on the generated flags and text.
function expectedShape(text: string, flags: { zeroNumber: boolean; range: boolean; fraction: boolean; letterSuffix: boolean }) {
  if (flags.zeroNumber) return 'number-missing-or-zero';
  if (flags.range) return 'number-range';
  if (flags.fraction) return 'fraction';
  if (flags.letterSuffix) return 'letter-after-number';
  if (UNIT_READ.test(text)) return 'unit-word';
  return 'none-of-these';
}

describe('Address_Shape classification', () => {
  it('gives every typed address exactly one listed shape, the first that matches', () => {
    /** **Validates: Requirements 8.1, 8.2, 8.3** */
    fc.assert(
      fc.property(addressText, ({ text, shape }) => {
        const got = classifyShape(text);
        expect(ADDRESS_SHAPES).toContain(got);
        expect(got).toBe(expectedShape(text, shape));
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('reads a text with no leading number as number-missing-or-zero', () => {
    /** **Validates: Requirements 8.2** */
    fc.assert(
      fc.property(word.map((w) => `X${w}`), fc.constantFrom('', ' ', '  '), (street, pad) => {
        expect(classifyShape(`${pad}${street} ${street}`)).toBe('number-missing-or-zero');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads a leading number of only zeros as number-missing-or-zero before any later shape', () => {
    /** **Validates: Requirements 8.3** */
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), word, fc.constantFrom('', '-7', ' 1/2', 'B', ' APT 4'), (zeros, w, tail) => {
        expect(classifyShape(`${'0'.repeat(zeros)}${tail} M${w} ST`)).toBe('number-missing-or-zero');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('Choices locality and street split', () => {
  const street = word.map((w) => `M${w} ST`);
  const locality = fc.uniqueArray(word, { minLength: 2, maxLength: 6 });

  it('is true when the part before the first comma is shared and the strings are distinct', () => {
    /** **Validates: Requirements 8.4, 8.5** */
    fc.assert(
      fc.property(street, locality, (s, towns) => {
        const choices = towns.map((t) => `${s}, ${t}, XX`);
        expect(choicesDifferOnlyByLocality(choices)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('is false when any street part differs, whatever follows the comma', () => {
    /** **Validates: Requirements 8.4, 8.5** */
    fc.assert(
      fc.property(street, street, word, word, (a, b, t1, t2) => {
        fc.pre(a !== b);
        expect(choicesDifferOnlyByLocality([`${a}, ${t1}`, `${b}, ${t2}`])).toBe(false);
        expect(choicesDifferOnlyByLocality([`${a}, ${t1}`, `${a}, ${t1}`, `${b}, ${t1}`])).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('is false for fewer than two choices and for choices that are all the same string', () => {
    /** **Validates: Requirements 8.4** */
    fc.assert(
      fc.property(street, word, fc.integer({ min: 1, max: 5 }), (s, t, n) => {
        const one = `${s}, ${t}`;
        expect(choicesDifferOnlyByLocality([])).toBe(false);
        expect(choicesDifferOnlyByLocality(Array.from({ length: n }, () => one))).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
