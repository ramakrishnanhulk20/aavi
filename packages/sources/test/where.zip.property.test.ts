// Does not cover the sample or exclusion builders, or how the feed sends the text.
// The street, town and exclusion parts are covered in where.property.test.ts.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildCandidateWhere } from '../src/where.js';
import { asciiUpper } from '../src/address.js';
import type { HomeKey } from '../src/address.js';
import type { SourceSpec } from '../src/types.js';
import { extendedSourceSpec, allowedText, houseNumber } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { wholeWordClause } from './helpers/likeOracle.js';

const ALLOWED = /^[A-Za-z0-9 '.\-/]*$/;
const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

// The filter without a ZIP, written out again here so the test does not lean on the code it checks.
// The street in these tests is one word, so it is its own core word.
function oracleWithoutZip(spec: SourceSpec, key: HomeKey): string | null {
  const parts = [asciiUpper(key.houseNumber), asciiUpper(key.streetPart)];
  if (!parts.every((p) => ALLOWED.test(p))) return null;
  if (spec.exclude !== undefined && !ALLOWED.test(spec.exclude.value)) return null;
  let text = wholeWordClause(spec.addressField, `${parts[0]!.replaceAll("'", "''")} `, parts[1]!.replaceAll("'", "''"));
  if (spec.exclude !== undefined) {
    const f = spec.exclude.field;
    text += ` AND (${f} IS NULL OR ${f} <> ${quoted(spec.exclude.value)})`;
  }
  if (spec.cityField !== undefined) {
    if (key.town === '' || !ALLOWED.test(key.town)) return null;
    text += ` AND UPPER(${spec.cityField}) = ${quoted(key.town)}`;
  }
  return text;
}

const hostile = fc.constantFrom(
  "O'Brien",
  "'",
  "''",
  '100%',
  '%',
  '_',
  '14_02',
  '14202 -- x',
  '--',
  "' OR 1=1",
  "14202' OR '1'='1",
  "'; DROP TABLE x; --",
  '\u2019',
  '\u2018x',
  '\u201C14202\u201D',
  '14202\u02BC',
  '14202\n',
  '\\',
  '',
);

const zipText = fc.oneof(
  hostile,
  allowedText({ maxLength: 12 }),
  fc.tuple(allowedText({ maxLength: 6 }), hostile, allowedText({ maxLength: 6 })).map(([a, b, c]) => a + b + c),
  fc.string({ maxLength: 12 }),
);

// One word with a punctuation mark, so it is never a direction or a street type.
const streetWord = fc.stringMatching(/^[A-Z]{2,6}[.'-][A-Z]{1,5}$/);

const town = allowedText({ minLength: 1, maxLength: 15 }).filter((t) => t.trim() !== '');

describe('buildCandidateWhere with a ZIP', () => {
  // Feature: socrata-nys, Property 5: One where builder, and the ZIP only as a quoted value
  // **Validates: Requirements 2.3, 2.10, 9.1, 9.2, 9.5, 9.6, 9.7**
  it('Property 5: the ZIP is added last as one quoted value, a refused ZIP gives null, and no zipField gives the text without a ZIP', () => {
    fc.assert(
      fc.property(
        extendedSourceSpec,
        houseNumber,
        streetWord,
        town,
        zipText,
        (spec, number, street, townText, zip) => {
          const key: HomeKey = { houseNumber: number, suffix: null, streetPart: street, zip, town: townText };
          const base = oracleWithoutZip(spec, key);
          const actual = buildCandidateWhere(spec, key);

          if (spec.zipField === undefined) {
            expect(actual).toBe(base);
            return;
          }
          if (base === null || !ALLOWED.test(zip)) {
            expect(actual).toBeNull();
            return;
          }
          expect(actual).toBe(`${base} AND ${spec.zipField} = ${quoted(zip)}`);
          // Whatever the visitor typed sits between the last pair of outer quotes, with every inner quote doubled.
          const tail = (actual as string).slice(`${base} AND ${spec.zipField} = `.length);
          expect(tail.startsWith("'") && tail.endsWith("'")).toBe(true);
          expect(tail.slice(1, -1).replaceAll("''", '')).not.toContain("'");
          expect(tail).not.toMatch(/[%_]/);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 5: One where builder, and the ZIP only as a quoted value
  // **Validates: Requirements 9.5, 9.7**
  it('Property 5: a ZIP with a wildcard, comment mark, Unicode quote or control character gives null', () => {
    fc.assert(
      fc.property(
        extendedSourceSpec.filter((s) => s.zipField !== undefined),
        houseNumber,
        streetWord,
        town,
        zipText.filter((z) => !ALLOWED.test(z)),
        (spec, number, street, townText, zip) => {
          const key: HomeKey = { houseNumber: number, suffix: null, streetPart: street, zip, town: townText };
          expect(buildCandidateWhere(spec, key)).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
