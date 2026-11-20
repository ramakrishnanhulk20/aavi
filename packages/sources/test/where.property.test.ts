// This file does not cover how the street part is derived from the Geocoder, or the feed's refusal to send a request.
// The street part is tested in address.property.test.ts.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildCandidateWhere, buildSampleWhere, buildExclusionClause } from '../src/where.js';
import { asciiUpper } from '../src/address.js';
import { quoteLiteral } from '../src/quote.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec, allowedText, houseNumber, forbiddenText, fieldName } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

describe('buildCandidateWhere', () => {
  // Feature: source-shapes, Property 11: Address patterns have the stated shape
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.5, 5.6**
  it('Property 11: the pattern, the only percent signs and the exclusion clause have the stated shape', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        houseNumber,
        allowedText({ minLength: 1, maxLength: 30 }),
        (generated, number, street) => {
          const { cityField: _unused, ...spec } = generated;
          const clause = buildCandidateWhere(spec, { houseNumber: number, streetPart: street, zip: '00000', town: '' });
          expect(clause).not.toBeNull();
          const text = clause as string;

          const n = asciiUpper(number);
          const s = asciiUpper(street);
          const literal =
            spec.addressPattern === 'spaced' ? quoted(`${n} %${s}%`) : quoted(`${n} ${s}%`);
          const base = `UPPER(${spec.addressField}) LIKE ${literal}`;

          const expected =
            spec.exclude === undefined
              ? base
              : `${base} AND (${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${quoted(spec.exclude.value)})`;
          expect(text).toBe(expected);

          const percents = spec.addressPattern === 'spaced' ? 2 : 1;
          expect(text.split('%').length - 1).toBe(percents);
          const suffix =
            spec.exclude === undefined
              ? undefined
              : ` AND (${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${quoted(spec.exclude.value)})`;
          expect(suffix === undefined ? text === base : text.endsWith(suffix)).toBe(true);
          expect(text.length).toBe(base.length + (suffix?.length ?? 0));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: source-shapes, Property 12: Refused text builds no query
  // **Validates: Requirements 5.4, 12.8**
  it('Property 12: a refused house number, street part or exclusion value gives no clause', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        fc.constantFrom<'prefix' | 'spaced'>('prefix', 'spaced'),
        fc.constantFrom<'number' | 'street' | 'exclude'>('number', 'street', 'exclude'),
        forbiddenText,
        houseNumber,
        allowedText({ minLength: 1, maxLength: 30 }),
        allowedText({ minLength: 1, maxLength: 10 }),
        fc.boolean(),
        (base, pattern, refused, bad, number, street, excludeValue, withExclude) => {
          const spec = {
            ...base,
            addressPattern: pattern,
            ...(withExclude || refused === 'exclude'
              ? { exclude: { field: 'EXCLUDEFIELD', value: refused === 'exclude' ? bad : excludeValue } }
              : {}),
          };
          if (!withExclude && refused !== 'exclude') delete (spec as { exclude?: unknown }).exclude;
          const key = {
            houseNumber: refused === 'number' ? bad : number,
            streetPart: refused === 'street' ? bad : street,
            zip: '00000',
            town: '',
          };
          expect(buildCandidateWhere(spec, key)).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// The 0.3.0 builder, kept as written before the town was added. It is the oracle for the unchanged part of the filter.
function oracleWhere030(spec: SourceSpec, key: { houseNumber: string; streetPart: string }): string | null {
  const number = quoteLiteral(asciiUpper(key.houseNumber));
  const street = quoteLiteral(asciiUpper(key.streetPart));
  if (number === null || street === null) return null;
  let exclusion: string | null = null;
  if (spec.exclude !== undefined) {
    const value = quoteLiteral(spec.exclude.value);
    if (value === null) return null;
    exclusion = `(${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${value})`;
  }
  const inner = (q: string): string => q.slice(1, -1);
  const middle = spec.addressPattern === 'spaced' ? ' %' : ' ';
  const base = `UPPER(${spec.addressField}) LIKE '${inner(number)}${middle}${inner(street)}%'`;
  return exclusion === null ? base : `${base} AND ${exclusion}`;
}

const ALLOWED_TEXT = /^[A-Za-z0-9 '.\-/]*$/;

// Texts a visitor or a Geocoder could send as a town, hostile ones first.
const HOSTILE_TOWNS = [
  "O'FALLON",
  "' OR 1=1",
  "X' OR '1'='1",
  '50% OFF',
  'ST_LOUIS',
  'A--B',
  "ST. LOUIS'--",
  '\u2019',
  '\u201CDENVER\u201D',
  'DENVER\u2018',
  'WASHINGTON; DROP',
];

const anyTown: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...HOSTILE_TOWNS),
  allowedText({ maxLength: 30 }),
  forbiddenText,
  fc.string({ maxLength: 30 }),
);

const keyWith = (houseNumberText: string, streetPart: string, town: string) => ({
  houseNumber: houseNumberText,
  streetPart,
  zip: '00000',
  town,
});

describe('buildCandidateWhere with a town', () => {
  // Feature: arcgis-cities, Property 1: The town reaches the filter only as a quoted value
  // **Validates: Requirements 2.1, 2.2, 2.4, 2.5, 2.7, 13.2**
  it('Property 1: the town is appended as a quoted value, and an empty or refused town gives no clause', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        fieldName,
        houseNumber,
        allowedText({ minLength: 1, maxLength: 30 }),
        anyTown,
        (generated, fallbackField, number, street, town) => {
          const cityField = generated.cityField ?? fallbackField;
          const spec: SourceSpec = { ...generated, cityField };
          const key = keyWith(number, street, town);
          const result = buildCandidateWhere(spec, key);

          const old = oracleWhere030(spec, key);
          expect(old).not.toBeNull();

          if (town === '' || !ALLOWED_TEXT.test(town)) {
            expect(result).toBeNull();
            return;
          }
          expect(result).toBe(`${old as string} AND UPPER(${cityField}) = ${quoted(town)}`);
          // Every apostrophe in the town is doubled, so no text can close the quote early.
          const tail = (result as string).slice((old as string).length + ` AND UPPER(${cityField}) = `.length);
          expect(tail.slice(1, -1).replaceAll("''", '')).not.toContain("'");
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: arcgis-cities, Property 2: Without cityField the query is the 0.3.0 query
  // **Validates: Requirements 3.1, 3.3, 3.5, 3.6, 3.7, 13.1**
  it('Property 2: a spec with no cityField gives the 0.3.0 text whatever the town is', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        fc.oneof(houseNumber, forbiddenText),
        fc.oneof(allowedText({ minLength: 1, maxLength: 30 }), forbiddenText),
        anyTown,
        (generated, number, street, town) => {
          const { cityField: _unused, ...spec } = generated;
          const key = keyWith(number, street, town);
          expect(buildCandidateWhere(spec, key)).toBe(oracleWhere030(spec, key));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('buildSampleWhere', () => {
  // Feature: arcgis-cities, Property 6: The sample filter is quoted and narrows to the spec's city
  // **Validates: Requirements 4.1, 4.2**
  it('Property 6: the sample filter ends with the quoted, upper-cased city, and a refused city gives null', () => {
    fc.assert(
      fc.property(sourceSpec, fieldName, anyTown, (generated, fallbackField, city) => {
        const cityField = generated.cityField ?? fallbackField;
        const withField: SourceSpec = {
          ...generated,
          cityField,
          locality: { ...generated.locality, city },
        };
        const exclusion = buildExclusionClause(withField);
        expect(exclusion).not.toBeNull();
        const upper = asciiUpper(city);
        const result = buildSampleWhere(withField);
        if (!ALLOWED_TEXT.test(upper)) {
          expect(result).toBeNull();
        } else {
          const suffix = ` AND UPPER(${cityField}) = ${quoted(upper)}`;
          expect(result).toBe(`${exclusion as string}${suffix}`);
          expect((result as string).endsWith(suffix)).toBe(true);
        }

        const { cityField: _unused, ...without } = withField;
        expect(buildSampleWhere(without)).toBe(buildExclusionClause(without));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
