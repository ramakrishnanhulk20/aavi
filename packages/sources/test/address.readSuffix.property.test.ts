// Covers only readSuffix on address text built from parts. It does not cover splitMatched, rowAddress, rowPasses,
// the row verdicts, the dialect filters, or the real network.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readSuffix, UNREADABLE } from '../src/address.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const DIRECTIONS = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'];
const NON_DIRECTION_LETTERS = 'ABCDFGHIJKLMOPQRTUVXYZ'.split('');

const houseNumber = fc.integer({ min: 1, max: 99999 }).map(String);
const streetName = fc.constantFrom('MAIN', 'OAK', 'ELM', 'MARKET', 'PINE');
const streetType = fc.constantFrom('ST', 'AVE', 'RD', 'DR');
const zip = fc.integer({ min: 10000, max: 99999 }).map(String);

const tail = fc
  .tuple(streetName, streetType, zip)
  .map(([name, type, z]) => `${name} ${type}, SPRINGFIELD, ST ${z}`);

const fraction = fc
  .tuple(fc.integer({ min: 1, max: 7 }), fc.integer({ min: 2, max: 8 }))
  .map(([n, d]) => `${n}/${d}`);
const letter = fc.constantFrom(...NON_DIRECTION_LETTERS);
const digits = fc.integer({ min: 1, max: 999 }).map(String);

type Reading = string | null | typeof UNREADABLE;

// Each form is a table row: how the text is written for a matched line or a row's address text, how the fraction
// column is joined to the house number (no space), and the reading the table says both must give.
interface Form {
  label: string;
  line: (num: string, rest: string) => string;
  column: ((num: string) => string) | null;
  expected: Reading;
}

const readableForm = fc.oneof(
  fraction.map(
    (f): Form => ({ label: 'fraction', line: (n, r) => `${n} ${f} ${r}`, column: null, expected: f }),
  ),
  letter.map(
    (l): Form => ({ label: 'joined', line: (n, r) => `${n}${l} ${r}`, column: (n) => `${n}${l}`, expected: l }),
  ),
  letter.map(
    (l): Form => ({ label: 'hyphen', line: (n, r) => `${n}-${l} ${r}`, column: (n) => `${n}-${l}`, expected: l }),
  ),
  letter.map(
    (l): Form => ({ label: 'single', line: (n, r) => `${n} ${l} ${r}`, column: (n) => `${n}${l}`, expected: l }),
  ),
);

const FIRST_TOKEN_JUNK = ['-307', '-1/2', 'A-B', '1/2A', '\u00bd', '-AB1'];
const SECOND_TOKEN_UNREADABLE = ['2B', '14-TH', '\u00bd', '1/2A', '3', '1/', '5C', '2NDS'];
const ORDINALS = ['14TH', '2ND', '3RD', '1ST', '21ST', '103RD'];
const STREET_WORDS = ['REAR', 'AB', 'BLK', 'UPPER', 'MARKET'];

const unreadableForm = fc.oneof(
  fc.constantFrom(...FIRST_TOKEN_JUNK).map(
    (junk): Form => ({
      label: 'first token with other text',
      line: (n, r) => `${n}${junk} ${r}`,
      column: (n) => `${n}${junk}`,
      expected: UNREADABLE,
    }),
  ),
  fc.constantFrom(...SECOND_TOKEN_UNREADABLE).map(
    (tok): Form => ({
      label: 'second token with a digit',
      line: (n, r) => `${n} ${tok} ${r}`,
      column: null,
      expected: UNREADABLE,
    }),
  ),
  fraction.map(
    (f): Form => ({
      label: 'hyphen fraction',
      line: (n, r) => `${n}-${f} ${r}`,
      column: (n) => `${n}-${f}`,
      expected: UNREADABLE,
    }),
  ),
  digits.map(
    (d): Form => ({
      label: 'hyphen digits',
      line: (n, r) => `${n}-${d} ${r}`,
      column: (n) => `${n}-${d}`,
      expected: UNREADABLE,
    }),
  ),
);

const noSuffixForm = fc.oneof(
  fc.constantFrom(...ORDINALS).map(
    (tok): Form => ({ label: 'ordinal', line: (n, r) => `${n} ${tok} ${r}`, column: null, expected: null }),
  ),
  fc.constantFrom(...STREET_WORDS).map(
    (tok): Form => ({ label: 'street word', line: (n, r) => `${n} ${tok} ${r}`, column: null, expected: null }),
  ),
  fc.constantFrom(...DIRECTIONS).map(
    (dir): Form => ({ label: 'direction', line: (n, r) => `${n} ${dir} ${r}`, column: null, expected: null }),
  ),
  fc.constant<Form>({ label: 'plain', line: (n, r) => `${n} ${r}`, column: (n) => n, expected: null }),
);

const anyForm = fc.oneof(readableForm, unreadableForm, noSuffixForm);

describe('Feature: m8-fixes-2, Property 14: The suffix reader never reads a direction letter and reads the same value on both sides', () => {
  /** Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10 */
  it('returns null for a direction letter directly after the house number', () => {
    fc.assert(
      fc.property(houseNumber, fc.constantFrom(...DIRECTIONS), tail, (num, dir, rest) => {
        return readSuffix(`${num} ${dir} ${rest}`) === null;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10 */
  it('gives the table reading for each form, the same for the matched line and a row text', () => {
    fc.assert(
      fc.property(houseNumber, anyForm, tail, tail, (num, form, restA, restB) => {
        const matched = readSuffix(form.line(num, restA));
        const rowText = readSuffix(form.line(num, restB));
        return matched === form.expected && rowText === form.expected;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10 */
  it('reads a fraction column joined to the house number with no space as the table says', () => {
    fc.assert(
      fc.property(houseNumber, anyForm, tail, (num, form, rest) => {
        if (form.column === null) return true;
        const column = readSuffix(form.column(num));
        const matched = readSuffix(form.line(num, rest));
        return column === form.expected && matched === column;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10 */
  it('returns an unreadable answer, never null and never a string, for text it cannot read', () => {
    fc.assert(
      fc.property(houseNumber, unreadableForm, tail, (num, form, rest) => {
        const reading = readSuffix(form.line(num, rest));
        return reading === UNREADABLE;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10 */
  it('returns null for an address line with no suffix, and for a blank fraction column', () => {
    fc.assert(
      fc.property(houseNumber, tail, (num, rest) => {
        return readSuffix(`${num} ${rest}`) === null && readSuffix(num) === null;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** Validates: Requirements 19.4 */
  it('reads a numbered street as a street word on both sides', () => {
    expect(readSuffix(['1500', '14TH ST NW'].join(' '))).toBeNull();
    expect(readSuffix(['1500', 'K ST NW'].join(' '))).toBe('K');
    expect(readSuffix(['1500', '2' + 'B ST NW'].join(' '))).toBe(UNREADABLE);
  });
});
