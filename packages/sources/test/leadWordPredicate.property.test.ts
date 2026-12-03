// Does not cover the real Specs. specs.leadWordHits.test.ts applies this predicate to them.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Class } from '../src/types.js';
import { namesGalvanized, namesLead } from '../src/leadWord.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALL_CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

// A key hits when it names lead and maps to anything milder than lead,
// or names galvanized and maps to unknown or non-lead.
export function leadWordHit(key: string, cls: Class): boolean {
  if (namesLead(key) && cls !== 'lead') return true;
  if (namesGalvanized(key) && (cls === 'unknown' || cls === 'non-lead')) return true;
  return false;
}

const DENIAL = new Set(['NON', 'NOT', 'NO', 'UNLIKELY', 'UNLILKELY']);

// Written a second way, with its own scan: words break at every change between a letter and a digit.
// A denial word stops only the LEAD or PB word directly after it. Galvanized has no denial.
function oracle(key: string, cls: Class): boolean {
  const words = key.toUpperCase().match(/[A-Z]+|[0-9]+/g) ?? [];
  const lead = words.some((w, i) => (w === 'LEAD' || w === 'PB') && !(i > 0 && DENIAL.has(words[i - 1]!)));
  const galv = words.some((w) => /^[GC]ALA?V[A-Z]*$/.test(w) || w === 'GIP' || w === 'GSLRR');
  return (lead && cls !== 'lead') || (galv && (cls === 'unknown' || cls === 'non-lead'));
}

const PIECES = [
  'Lead', 'lead', 'LEAD', 'PB', 'pb', 'Galv', 'Galavanized', 'Calvanized', 'GIP', 'GSLRR',
  'Leader', 'Pbx', 'Copper', 'Non', 'Plastic', '1/2"', 'Galvanized', 'lead-lined',
  'unlikely', 'not', 'No', 'Nonsense', 'PB1', 'LEAD2', '3/4LEAD', 'GIP1', '1GALV', 'GSLRR2', 'Replaced',
];
const SEPARATORS = [' ', '/', '-', ', ', '\\', '&', ' & ', '', '.'];

const keyArb = fc
  .array(fc.tuple(fc.constantFrom(...PIECES), fc.constantFrom(...SEPARATORS)), { minLength: 0, maxLength: 5 })
  .map((pairs) => pairs.map(([piece, sep]) => piece + sep).join(''));
const classArb = fc.constantFrom(...ALL_CLASSES);

describe('lead-word predicate', () => {
  // **Validates: Requirements 2.1, 2.2**
  it('hits exactly when the key names a lead or galvanized word and the class is milder', () => {
    fc.assert(
      fc.property(keyArb, classArb, (key, cls) => leadWordHit(key, cls) === oracle(key, cls)),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 2.1, 2.2**
  it('never hits a key with no lead or galvanized word, whatever its class', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('Copper', 'Plastic', 'Unknown', 'Leader', 'Pbx', 'Iron', 'PEX'), { maxLength: 4 }),
        classArb,
        (words, cls) => !leadWordHit(words.join(' '), cls),
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 2.1, 2.2**
  it('never hits a key mapped to lead, and not galvanized at galvanized', () => {
    fc.assert(
      fc.property(keyArb, (key) => !leadWordHit(key, 'lead')),
      { numRuns: RUNS_HEAVY },
    );
    expect(leadWordHit('Lead', 'lead')).toBe(false);
    expect(leadWordHit('Galvanized', 'galvanized-requiring-replacement')).toBe(false);
    expect(leadWordHit('Lead-lined galvanized', 'lead')).toBe(false);
  });

  it('hits the known nys keys of Requirement 2.5 at the classes the file gives them', () => {
    for (const key of ['Copper/Lead', 'PB', 'Galvanized/Lead?', 'GSLRR', 'Galavnized', 'Galavanized', 'PEX to GIP']) {
      expect(leadWordHit(key, 'unknown'), key).toBe(true);
    }
    expect(leadWordHit('Galvanized/Lead?', 'galvanized-requiring-replacement')).toBe(true);
    expect(leadWordHit('Iron Calvanized & Copper', 'unknown')).toBe(true);
  });

  it('does not hit a denied or hedged lead phrase', () => {
    expect(leadWordHit('Non-Lead', 'non-lead')).toBe(false);
    expect(leadWordHit('Unknown but unlikely lead', 'unknown')).toBe(false);
    expect(leadWordHit('NOT LEAD', 'non-lead')).toBe(false);
    expect(leadWordHit('No lead service line.', 'non-lead')).toBe(false);
  });

  it('does not hit a word that only contains the letters', () => {
    expect(leadWordHit('Leader', 'unknown')).toBe(false);
    expect(leadWordHit('Pbx', 'unknown')).toBe(false);
    expect(leadWordHit('Copper', 'non-lead')).toBe(false);
  });
});
