// Does not cover the geocoder, the feed or any file write. It checks only the address pattern the recorder builds from a building's number and word.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { addressCheck } from '../scripts/record-fixtures.js';
import { BUILDINGS } from '../scripts/buildings.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const keys = Object.keys(BUILDINGS);

const key = fc.constantFrom(...keys);
const spaces = fc.integer({ min: 1, max: 3 }).map((n) => ' '.repeat(n));
const direction = fc.option(fc.constantFrom('N', 'S', 'E', 'W'), { nil: undefined });
// A character that ends a word: anything but a letter or digit.
const edge = fc.constantFrom(' ', ',', '.', '-', '/', '');
const rest = fc.stringMatching(/^[ ,.A-Z0-9-]{0,20}$/);
const nextChar = fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''));

function build(k: string, gap: string, dir: string | undefined, gap2: string): string {
  const b = BUILDINGS[k]!;
  return `${b.number}${gap}${dir === undefined ? '' : `${dir}${gap2}`}${b.word}`;
}

describe('Property 12: the recorder address check matches only its own building', () => {
  /** **Validates: Requirements 7.5** */
  it('accepts the number, an optional direction and the word ending at a word edge', () => {
    fc.assert(
      fc.property(key, spaces, direction, spaces, edge, rest, (k, gap, dir, gap2, end, tail) => {
        const text = build(k, gap, dir, gap2) + end + (end === '' ? '' : tail);
        expect(addressCheck(k)(text)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 7.5** */
  it('accepts the address in lower case', () => {
    fc.assert(
      fc.property(key, spaces, direction, spaces, (k, gap, dir, gap2) => {
        const text = build(k, gap, dir, gap2).toLowerCase();
        expect(addressCheck(k)(text)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 7.5** */
  it('rejects a longer word that starts with the building word', () => {
    fc.assert(
      fc.property(key, spaces, direction, spaces, nextChar, rest, (k, gap, dir, gap2, extra, tail) => {
        const text = build(k, gap, dir, gap2) + extra + tail;
        expect(addressCheck(k)(text)).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 7.5** */
  it('rejects a different house number or a different street word', () => {
    fc.assert(
      fc.property(key, key, spaces, (a, b, gap) => {
        const ba = BUILDINGS[a]!;
        const bb = BUILDINGS[b]!;
        fc.pre(bb.number !== ba.number || bb.word !== ba.word);
        const text = `${bb.number}${gap}${bb.word} `;
        const other = new RegExp(`^${ba.number} +(?:[NSEW] +)?${ba.word}(?![A-Z0-9])`);
        expect(addressCheck(a)(text)).toBe(other.test(text.toUpperCase()));
        expect(addressCheck(a)(text)).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 7.5** */
  it('rejects a tab in place of the plain spaces', () => {
    fc.assert(
      fc.property(key, (k) => {
        const b = BUILDINGS[k]!;
        expect(addressCheck(k)(`${b.number}\t${b.word} `)).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses everything for a key with no building', () => {
    expect(addressCheck('nowhere')(['1', 'MAIN', 'ST'].join(' '))).toBe(false);
  });
});
