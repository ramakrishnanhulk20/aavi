// This file does not cover how the street part is derived from the Geocoder, or the feed's refusal to send a request.
// The street part is tested in address.property.test.ts. The split pattern's exact text is in where.split.property.test.ts.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildCandidateWhere, buildSampleWhere, buildExclusionClause } from '../src/where.js';
import { asciiUpper } from '../src/address.js';
import { filterStyleFor } from '../src/feed.js';
import { quoteLiteral } from '../src/quote.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec, wideSourceSpec, allowedText, houseNumber, forbiddenText, fieldName } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { filterMatches, wholeWordClause } from './helpers/likeOracle.js';

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

// The test's own lists, written out again so no oracle reads the lists in where.ts.
const DIRECTIONS = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'NORTH', 'SOUTH', 'EAST', 'WEST'];
const TYPE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['ST', 'STREET'],
  ['AVE', 'AVENUE'],
  ['AV', 'AVENUE'],
  ['RD', 'ROAD'],
  ['DR', 'DRIVE'],
  ['LN', 'LANE'],
  ['BLVD', 'BOULEVARD'],
  ['CT', 'COURT'],
  ['PL', 'PLACE'],
  ['TER', 'TERRACE'],
  ['CIR', 'CIRCLE'],
  ['PKWY', 'PARKWAY'],
  ['HWY', 'HIGHWAY'],
  ['TRL', 'TRAIL'],
  ['SQ', 'SQUARE'],
];
const LISTED = new Set([...DIRECTIONS, ...TYPE_PAIRS.flat(), 'WAY']);
const ANY_TYPE = [...LISTED].filter((w) => !DIRECTIONS.includes(w));

// A made-up street name: letters only, and never a direction or a street type.
const streetName = fc.stringMatching(/^[A-Z]{4,12}$/).filter((w) => !LISTED.has(w));
const directionWord = fc.constantFrom(...DIRECTIONS);
const typeWord = fc.constantFrom(...ANY_TYPE);
const maybe = <T>(a: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> => fc.option(a, { nil: undefined });

const joinWords = (words: ReadonlyArray<string | undefined>): string =>
  words.filter((w): w is string => w !== undefined).join(' ');

const escaped = (text: string): string => text.replaceAll("'", "''");

describe('buildCandidateWhere', () => {
  // Feature: source-shapes, Property 11: Address patterns have the stated shape
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.5, 5.6**
  it('Property 11: the pattern, the only percent signs and the exclusion clause have the stated shape', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        houseNumber,
        maybe(directionWord),
        streetName,
        maybe(typeWord),
        (generated, number, direction, name, type) => {
          const { cityField: _unused, ...spec } = generated;
          const street = joinWords([direction, name, type]);
          const clause = buildCandidateWhere(spec, { houseNumber: number, suffix: null, streetPart: street, zip: '00000', town: '' });
          expect(clause).not.toBeNull();
          const text = clause as string;

          const n = asciiUpper(number);
          const base = wholeWordClause(spec.addressField, `${escaped(n)} `, name);

          const expected =
            spec.exclude === undefined
              ? base
              : `${base} AND (${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${quoted(spec.exclude.value)})`;
          expect(text).toBe(expected);

          expect(text.split('%').length - 1).toBe(4);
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
            suffix: null, streetPart: refused === 'street' ? bad : street,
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

// The filter before the town was added, written out again. It is the oracle for the unchanged part of the filter.
// The core word is passed in by the test, which built the street from parts and so knows it.
function oracleBase(spec: SourceSpec, key: { houseNumber: string; streetPart: string }, core: string): string | null {
  const number = quoteLiteral(asciiUpper(key.houseNumber));
  const street = quoteLiteral(asciiUpper(key.streetPart));
  const quotedCore = quoteLiteral(core);
  if (number === null || street === null || quotedCore === null) return null;
  let exclusion: string | null = null;
  if (spec.exclude !== undefined) {
    const value = quoteLiteral(spec.exclude.value);
    if (value === null) return null;
    exclusion = `(${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${value})`;
  }
  const inner = (q: string): string => q.slice(1, -1);
  const base = wholeWordClause(spec.addressField, `${inner(number)} `, inner(quotedCore));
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
  suffix: null,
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
        streetName,
        maybe(typeWord),
        anyTown,
        (generated, fallbackField, number, name, type, town) => {
          const cityField = generated.cityField ?? fallbackField;
          const spec: SourceSpec = { ...generated, cityField };
          const key = keyWith(number, joinWords([name, type]), town);
          const result = buildCandidateWhere(spec, key);

          const old = oracleBase(spec, key, name);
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
        fc.oneof(streetName.map((name) => ({ street: name, core: name })), forbiddenText.map((bad) => ({ street: bad, core: bad }))),
        anyTown,
        (generated, number, { street, core }, town) => {
          const { cityField: _unused, ...spec } = generated;
          const key = keyWith(number, street, town);
          expect(buildCandidateWhere(spec, key)).toBe(oracleBase(spec, key, core));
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

// Every spec of the pattern, with the exclusion left out so the town, ZIP and exclusion clauses cannot refuse the key.
const PATTERNS = ['prefix', 'spaced', 'split'] as const;
type Pattern = (typeof PATTERNS)[number];

const specWithPattern = (pattern: Pattern): fc.Arbitrary<SourceSpec> =>
  wideSourceSpec
    .filter((s) => s.addressPattern === pattern && (pattern !== 'split' || s.houseNumberField !== undefined))
    .map((s): SourceSpec => {
      const { exclude: _exclude, ...rest } = s;
      return rest;
    });

// The address text a row holds for the pattern: the split pattern keeps the number in its own column.
const rowText = (pattern: Pattern, number: string, street: string): string =>
  pattern === 'split' ? street : `${number} ${street}`;

function filterFor(spec: SourceSpec, number: string, street: string): string {
  const key = { houseNumber: number, suffix: null, streetPart: street, zip: '00000', town: 'TESTVILLE' };
  const where = buildCandidateWhere(spec, key, filterStyleFor(spec));
  expect(where).not.toBeNull();
  return where as string;
}

function filterAccepts(spec: SourceSpec, pattern: Pattern, number: string, confirmedStreet: string, row: string): boolean {
  const where = filterFor(spec, number, confirmedStreet);
  if (pattern === 'split' && !where.includes(` = '${number}' AND (UPPER(`)) return false;
  return filterMatches(where, rowText(pattern, number, row));
}

const differences = {
  'a missing street type': ({ direction, name, type }: Shape) => ({
    confirmed: joinWords([direction, name, type.first]),
    row: joinWords([direction, name]),
  }),
  'the other spelling of the type': ({ direction, name, type }: Shape) => ({
    confirmed: joinWords([direction, name, type.first]),
    row: joinWords([direction, name, type.second]),
  }),
  'a missing direction word': ({ direction, name, type }: Shape) => ({
    confirmed: joinWords([direction, name, type.first]),
    row: joinWords([name, type.first]),
  }),
  'an extra direction word': ({ direction, name, type }: Shape) => ({
    confirmed: joinWords([name, type.first]),
    row: joinWords([direction, name, type.first]),
  }),
};

interface Shape {
  direction: string;
  name: string;
  type: { first: string; second: string };
}

const shape: fc.Arbitrary<Shape> = fc.record({
  direction: directionWord,
  name: streetName,
  type: fc.constantFrom(...TYPE_PAIRS).chain(([a, b]) =>
    fc.boolean().map((swap) => (swap ? { first: b, second: a } : { first: a, second: b })),
  ),
});

describe('the candidate filter against another way of writing the same home', () => {
  // Feature: m8-fixes-2, Property 25: A record of the same home written another way is always matched by the filter
  // **Validates: Requirements 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 28.10, 28.12, 28.14, 28.15**
  it.each(PATTERNS)('Property 25: with the %s pattern, the number and the core word with any direction word and type around them match', (pattern) => {
    fc.assert(
      fc.property(
        specWithPattern(pattern),
        houseNumber,
        streetName,
        maybe(directionWord),
        maybe(typeWord),
        maybe(directionWord),
        maybe(typeWord),
        (spec, number, name, confirmedDirection, confirmedType, rowDirection, rowType) => {
          const confirmed = joinWords([confirmedDirection, name, confirmedType]);
          const row = joinWords([rowDirection, name, rowType]);
          expect(filterAccepts(spec, pattern, number, confirmed, row)).toBe(true);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  describe.each(PATTERNS)('with the %s pattern', (pattern) => {
    it.each(Object.keys(differences) as Array<keyof typeof differences>)('Property 25: a row that differs only by %s matches', (difference) => {
      fc.assert(
        fc.property(specWithPattern(pattern), houseNumber, shape, (spec, number, parts) => {
          const { confirmed, row } = differences[difference](parts);
          expect(filterAccepts(spec, pattern, number, confirmed, row)).toBe(true);
        }),
        { numRuns: RUNS_HEAVY },
      );
    });
  });

  // Feature: m8-fixes-2, Property 25: A record of the same home written another way is always matched by the filter
  // **Validates: Requirements 28.2, 28.9**
  it('Property 25: a street part with no word left after the drop uses the whole street part, and another number never matches', () => {
    fc.assert(
      fc.property(
        specWithPattern('prefix'),
        houseNumber,
        houseNumber,
        fc.constantFrom(...LISTED),
        (spec, number, other, word) => {
          fc.pre(number !== other);
          expect(filterAccepts(spec, 'prefix', number, word, word)).toBe(true);
          const where = filterFor(spec, number, word);
          expect(filterMatches(where, rowText('prefix', other, word))).toBe(false);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// A street name that only resembles the core word is another street. Fetching it fills the candidate list, and a
// full list is never answered, so the filter asks for the core word as a whole word.
const extraLetters = fc.stringMatching(/^[A-Z]{1,4}$/);
// DC names streets by one letter. A direction letter is left out: it is dropped, and the whole street part is used.
const letterStreet = fc.constantFrom(...'ABCDFGHIJKLMOPQRTUVXYZ'.split(''));

describe('the candidate filter against another street that only resembles the core word', () => {
  // Feature: m8-fixes-2, Property 26: A street whose name only contains the core word is not fetched
  // **Validates: Requirements 28.18, 28.19, 28.20**
  describe.each(PATTERNS)('with the %s pattern', (pattern) => {
    it('Property 26: a longer street name that starts with, ends with or holds the core word does not match', () => {
      fc.assert(
        fc.property(
          specWithPattern(pattern),
          houseNumber,
          streetName,
          extraLetters,
          extraLetters,
          maybe(directionWord),
          typeWord,
          (spec, number, name, before, after, direction, type) => {
            const confirmed = joinWords([direction, name, type]);
            for (const other of [`${name}${after}`, `${before}${name}`, `${before}${name}${after}`]) {
              expect(filterAccepts(spec, pattern, number, confirmed, joinWords([direction, other, type]))).toBe(false);
            }
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([name]))).toBe(true);
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('Property 26: a one-letter street matches itself and no street that only holds the letter', () => {
      fc.assert(
        fc.property(
          specWithPattern(pattern),
          houseNumber,
          letterStreet,
          streetName,
          typeWord,
          directionWord,
          (spec, number, letter, filler, type, quadrant) => {
            const confirmed = joinWords([letter, type, quadrant]);
            const holdsLetter = `${filler}${letter}${filler}`;
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([letter, type, quadrant]))).toBe(true);
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([letter]))).toBe(true);
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([holdsLetter, type, quadrant]))).toBe(false);
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([`${letter}${filler}`, type, quadrant]))).toBe(false);
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('Property 26: a numbered street does not match a longer number that ends the same way', () => {
      fc.assert(
        fc.property(
          specWithPattern(pattern),
          houseNumber,
          fc.integer({ min: 1, max: 9 }),
          fc.integer({ min: 1, max: 9 }),
          typeWord,
          maybe(directionWord),
          (spec, number, tens, ones, type, quadrant) => {
            const confirmed = joinWords([`${ones}TH`, type, quadrant]);
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([`${ones}TH`, type, quadrant]))).toBe(true);
            expect(filterAccepts(spec, pattern, number, confirmed, joinWords([`${tens}${ones}TH`, type, quadrant]))).toBe(false);
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });
  });
});

