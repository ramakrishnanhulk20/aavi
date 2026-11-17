// This file does not cover how the street part is derived from the Geocoder.
// That join is tested in address.property.test.ts.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildCandidateWhere } from '../src/where.js';
import { splitMatched, asciiUpper } from '../src/address.js';
import { detroitSpec } from '../src/spec.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .-/'";
const FORBIDDEN = ['%', '_', '[', ']', '^', '\\', '\n', '\t', ';', '"', '*', '\u2019', '\u0131'];

const allowedChar = fc.oneof(
  { weight: 3, arbitrary: fc.constant("'") },
  { weight: 6, arbitrary: fc.constantFrom(...ALPHABET.split('')) },
);
const allowedText = fc.array(allowedChar, { minLength: 1, maxLength: 40 }).map((cs) => cs.join(''));
const houseNumber = fc.integer({ min: 1, max: 99999 }).map(String);

const forbiddenText = fc
  .tuple(fc.array(allowedChar, { maxLength: 20 }), fc.constantFrom(...FORBIDDEN), fc.array(allowedChar, { maxLength: 20 }))
  .map(([a, c, b]) => a.join('') + c + b.join(''));

// Quoted literals in a clause, where '' inside a literal is one quote.
function literalsOf(clause: string): string[] {
  return clause.match(/'(?:[^']|'')*'/g) ?? [];
}

describe('buildCandidateWhere', () => {
  // Feature: core-slice, Property 6: The only wildcard in a Where_Clause is the builder's trailing percent
  // **Validates: Requirements 5.4, 5.6, 5.7, 7.1, 7.2, 15.4**
  it('Property 6: one percent, last inside the LIKE literal, no underscore in any literal', () => {
    fc.assert(
      fc.property(houseNumber, allowedText, (number, street) => {
        const clause = buildCandidateWhere(detroitSpec, { houseNumber: number, streetPart: street, zip: '00000' });
        expect(clause).not.toBeNull();
        const text = clause as string;

        expect(text.split('%').length - 1).toBe(1);

        const literals = literalsOf(text);
        const withPercent = literals.filter((l) => l.includes('%'));
        expect(withPercent).toHaveLength(1);
        expect(withPercent[0].endsWith("%'")).toBe(true);
        expect(text).toContain(`LIKE ${withPercent[0]}`);
        expect(literals.some((l) => l.includes('_'))).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 6: a forbidden character in either part gives null', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.tuple(forbiddenText, allowedText),
          fc.tuple(houseNumber, forbiddenText),
        ),
        ([number, street]) => {
          expect(buildCandidateWhere(detroitSpec, { houseNumber: number, streetPart: street, zip: '00000' })).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: core-slice, Property 6: The only wildcard in a Where_Clause is the builder's trailing percent
  // **Validates: Requirements 7.1, 7.2**
  it('Property 6b: the clause depends only on the Geocoder components, not the typed text', () => {
    fc.assert(
      fc.property(
        houseNumber,
        allowedText.filter((s) => s.trim().length > 0 && s === s.trim() && !/\s/.test(s)),
        fc.string({ maxLength: 60 }),
        (number, street, typed) => {
          const match = {
            matchedAddress: `${number} ${street}, TESTVILLE, XX, 00000`,
            addressComponents: { streetName: street, zip: '00000' },
          };
          const key = splitMatched(match as never);
          expect(key).not.toBeNull();

          const clause = buildCandidateWhere(detroitSpec, key!);
          const quoted = `'${asciiUpper(`${number} ${street}`).replace(/'/g, "''")}%'`;
          expect(clause).toBe(
            `UPPER(${detroitSpec.addressField}) LIKE ${quoted}` +
              ` AND (${detroitSpec.excludeField} IS NULL OR ${detroitSpec.excludeField} <> '${detroitSpec.excludeValue}')`,
          );

          // The typed text is not an input to the builder, so it cannot appear in the clause
          // unless it happens to equal part of the Geocoder's own text.
          if (typed.length >= 3 && !(number + street).toUpperCase().includes(typed.toUpperCase())) {
            expect(clause as string).not.toContain(typed);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
