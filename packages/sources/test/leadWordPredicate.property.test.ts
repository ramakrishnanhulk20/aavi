// Does not cover the real Specs. specs.leadWordHits.test.ts applies this predicate to them.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { engineKeyFor } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALL_CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

// A word is a run of letters. Misspellings of "galvanized" that the nys file holds
// ("Galavnized", "Calvanized") must hit, so the galvanized test is a pattern, not the bare text GALV.
const GALVANIZED_WORD = /^[GC]ALA?V/;

function wordsOf(key: string): string[] {
  const text = (engineKeyFor(key) ?? '').toUpperCase();
  return text.split(/[^A-Z]+/).filter((w) => w !== '');
}

// A key that denies or hedges ("Non-Lead", "Unknown but unlikely lead") says its own class.
// Run on the real Specs, the bare word rule hit 93 keys, and 83 of them were such phrases mapped to the class they state.
const HEDGE_WORDS = new Set(['NON', 'NOT', 'NO', 'UNKNOWN', 'UNKNOW', 'UNLIKELY', 'UNLILKELY', 'LIKELY', 'COULD']);

export function namesLead(key: string): boolean {
  const words = wordsOf(key);
  if (words.some((w) => HEDGE_WORDS.has(w))) return false;
  return words.some((w) => w === 'LEAD' || w === 'PB');
}

export function namesGalvanized(key: string): boolean {
  return wordsOf(key).some((w) => w === 'GIP' || w === 'GSLRR' || GALVANIZED_WORD.test(w));
}

// A key hits when it names lead and maps to anything milder than lead,
// or names galvanized and maps to unknown or non-lead.
export function leadWordHit(key: string, cls: Class): boolean {
  if (namesLead(key) && cls !== 'lead') return true;
  if (namesGalvanized(key) && (cls === 'unknown' || cls === 'non-lead')) return true;
  return false;
}

// Written a second way, with patterns on the whole text, so the two readings can disagree.
function oracle(key: string, cls: Class): boolean {
  const text = ` ${(engineKeyFor(key) ?? '').toUpperCase()} `;
  const hedged = /[^A-Z](NON|NOT|NO|UNKNOWN|UNKNOW|UNLIKELY|UNLILKELY|LIKELY|COULD)(?![A-Z])/.test(text);
  const lead = !hedged && /[^A-Z](LEAD|PB)(?![A-Z])/.test(text);
  const galv = /[^A-Z]([GC]ALA?V[A-Z]*|GIP|GSLRR)(?![A-Z])/.test(text);
  return (lead && cls !== 'lead') || (galv && (cls === 'unknown' || cls === 'non-lead'));
}

const PIECES = [
  'Lead', 'lead', 'LEAD', 'PB', 'pb', 'Galv', 'Galavanized', 'Calvanized', 'GIP', 'GSLRR',
  'Leader', 'Pbx', 'Copper', 'Non', 'Plastic', '1/2"', 'Unknown', 'Galvanized', 'lead-lined',
  'unlikely', 'not', 'No', 'could be', 'Nonsense',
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
