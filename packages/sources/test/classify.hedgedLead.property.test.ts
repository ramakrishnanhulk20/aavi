// Does not cover official parts, galvanized-only values, or the real city specs. The expected class comes from
// the tables below, written here, and never from the lead-word predicate or the classifier in src.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classifyRecord } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALL_CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

// What a hedged lead name does to each base: only a base milder than unknown moves.
const HEDGED_EXPECTED: Readonly<Record<Class, Class>> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'galvanized-requiring-replacement',
  unknown: 'unknown',
  'non-lead': 'unknown',
};

const NEUTRAL = ['COPPER', 'PLASTIC', 'PEX', 'IRON', 'BRASS', 'STEEL', '1/2"'];
const LEAD_WORDS = ['LEAD', 'Lead', 'lead', 'PB', 'pb'];
const HEDGE_WORDS = ['LIKELY', 'likely', 'Could', 'COULD', 'UNKNOWN', 'Unknown', 'unknown'];
const GALV_WORDS = ['GALV', 'Galvanized', 'GIP', 'GSLRR'];

function shuffled(words: string[], order: number[]): string {
  return words
    .map((w, i) => ({ w, k: order[i % order.length] as number }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.w)
    .join(' ');
}

const order = fc.array(fc.nat({ max: 50 }), { minLength: 1, maxLength: 6 });
const neutral = fc.array(fc.constantFrom(...NEUTRAL), { maxLength: 2 });

const hedgedLead = fc
  .tuple(neutral, fc.constantFrom(...LEAD_WORDS), fc.constantFrom(...HEDGE_WORDS), order)
  .map(([n, lead, hedge, o]) => shuffled([...n, lead, hedge], o));

const hedgedLeadWithGalv = fc
  .tuple(hedgedLead, fc.constantFrom(...GALV_WORDS))
  .map(([text, galv]) => `${text} including lead-lined ${galv}`);

const plainLead = fc
  .tuple(neutral, fc.constantFrom(...LEAD_WORDS), order)
  .map(([n, lead, o]) => shuffled([...n, lead], o));

// Map keys carry a prefix no value above can have, so the value is absent from the map.
const absentMap = fc.dictionary(
  fc.stringMatching(/^[A-Z0-9]{1,6}$/).map((k) => `MAP-${k}`),
  fc.constantFrom(...ALL_CLASSES),
  { maxKeys: 5 },
);

const baseArb = fc.constantFrom(...ALL_CLASSES);

function overall(base: Class, map: Readonly<Record<string, Class>>, raw: string): Class {
  const spec = {
    wholeLine: { field: 'W', classMap: { BASE: base } },
    utilitySide: { raiseOnly: [{ field: 'R', classMap: map }] },
  };
  return classifyRecord({ W: 'BASE', R: raw }, spec).overall;
}

describe('Property 21: A hedged lead name lifts to unknown and lowers nothing', () => {
  // Feature: m8-fixes-2, Property 21: A hedged lead name lifts to unknown and lowers nothing
  // **Validates: Requirements 4.13, 21.1, 21.3, 21.6, 21.12**
  it('gives unknown for a non-lead base and the base for every other base', () => {
    fc.assert(
      fc.property(baseArb, absentMap, hedgedLead, (base, map, raw) => {
        expect(overall(base, map, raw)).toBe(HEDGED_EXPECTED[base]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 21: A hedged lead name lifts to unknown and lowers nothing
  // **Validates: Requirements 21.4, 21.5, 21.12**
  it('ignores a galvanized word in the same value', () => {
    fc.assert(
      fc.property(baseArb, absentMap, hedgedLeadWithGalv, (base, map, raw) => {
        expect(overall(base, map, raw)).toBe(HEDGED_EXPECTED[base]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 21: A hedged lead name lifts to unknown and lowers nothing
  // **Validates: Requirements 21.5, 21.12**
  it('lifts a non-lead base to unknown when the map lists the value as non-lead or unknown', () => {
    fc.assert(
      fc.property(
        baseArb,
        fc.constantFrom<Class>('non-lead', 'unknown'),
        hedgedLead,
        (base, listedAs, raw) => {
          expect(overall(base, { [raw]: listedAs }, raw)).toBe(HEDGED_EXPECTED[base]);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 21: A hedged lead name lifts to unknown and lowers nothing
  // **Validates: Requirements 21.2**
  it('gives lead for a lead name with no hedge word, over any base', () => {
    fc.assert(
      fc.property(baseArb, absentMap, plainLead, (base, map, raw) => {
        expect(overall(base, map, raw)).toBe('lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
