// Covers only the two name checks. It does not cover reading files, ordering, or writing the output.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkFileName, checkKeyMatches, GenError } from '../scripts/gen-registry.js';

const PATTERN = /^[a-z][a-z0-9]{0,31}$/;
const PATTERN_TEXT = '^[a-z][a-z0-9]{0,31}$';

const goodStem = fc.stringMatching(PATTERN);
const badStem = fc
  .oneof(
    fc.string({ maxLength: 40 }),
    fc.stringMatching(/^[A-Z0-9_.\- ][a-zA-Z0-9_.\- ]{0,10}$/),
    fc.stringMatching(/^[a-z][a-z0-9]{32,40}$/),
  )
  .filter((s) => !PATTERN.test(s));

function thrown(fn: () => unknown): GenError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GenError);
    return error as GenError;
  }
  throw new Error('expected a GenError');
}

describe('Property 4: a bad file name or key mismatch fails the generator, naming the file', () => {
  /**
   * **Validates: Requirements 2.5, 10.5**
   */
  it('a stem outside the pattern throws a GenError naming the file and the pattern', () => {
    fc.assert(
      fc.property(badStem, (stem) => {
        const fileName = `${stem}.json`;
        const error = thrown(() => checkFileName(fileName));
        expect(error.file).toBe(fileName);
        expect(error.message).toContain(fileName);
        expect(error.message).toContain(PATTERN_TEXT);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 2.5**
   */
  it('a stem inside the pattern returns the stem', () => {
    fc.assert(
      fc.property(goodStem, (stem) => {
        expect(checkFileName(`${stem}.json`)).toBe(stem);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 2.6, 10.5**
   */
  it('a spec key that differs from the stem throws a GenError naming the file, expected and found keys', () => {
    fc.assert(
      fc.property(goodStem, fc.string({ maxLength: 40 }), (stem, found) => {
        fc.pre(found !== stem);
        const fileName = `${stem}.json`;
        const error = thrown(() => checkKeyMatches(fileName, found));
        expect(error.file).toBe(fileName);
        expect(error.message).toContain(fileName);
        expect(error.message).toContain(JSON.stringify(stem));
        expect(error.message).toContain(JSON.stringify(found));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 2.6**
   */
  it('a spec key equal to the stem passes', () => {
    fc.assert(
      fc.property(goodStem, (stem) => {
        expect(() => checkKeyMatches(`${stem}.json`, stem)).not.toThrow();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
