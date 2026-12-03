// Does not cover official parts (classify.officialAbsent.property.test.ts), raise-only values that are
// listed in their map, or the real city specs. Raw values are built from word lists here, so the test
// does not depend on the lead-word predicate in src.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import type { Class, SideResult } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALL_CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

const NEUTRAL = ['COPPER', 'PLASTIC', 'PEX', 'IRON', 'BRASS', 'STEEL', '1/2"', 'Leader', 'Pbx', 'goosenecks'];
const LEAD_WORDS = ['LEAD', 'Lead', 'lead', 'PB', 'pb'];
const GALV_WORDS = ['GALV', 'Galvanized', 'GIP', 'GSLRR'];
const SEPARATORS = [' ', '/', '-', ', '];

function join(parts: readonly string[], seps: readonly string[]): string {
  return parts.map((p, i) => p + (i < parts.length - 1 ? (seps[i % seps.length] as string) : '')).join('');
}

function textWith(words: readonly string[]): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.array(fc.constantFrom(...NEUTRAL), { maxLength: 2 }),
      fc.constantFrom(...words),
      fc.array(fc.constantFrom(...NEUTRAL), { maxLength: 2 }),
      fc.array(fc.constantFrom(...SEPARATORS), { minLength: 1, maxLength: 4 }),
    )
    .map(([before, word, after, seps]) => join([...before, word, ...after], seps));
}

const HEDGE_WORDS = ['LIKELY', 'Could', 'unknown'];

const leadText = textWith(LEAD_WORDS);
const galvText = textWith(GALV_WORDS);
const bothText = fc.tuple(textWith(LEAD_WORDS), textWith(GALV_WORDS)).map(([a, b]) => `${a} ${b}`);
const hedgedText = fc
  .tuple(textWith(LEAD_WORDS), fc.constantFrom(...HEDGE_WORDS))
  .map(([a, hedge]) => `${hedge} ${a}`);
const plainText = fc
  .array(fc.constantFrom(...NEUTRAL), { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join(' '));

// Map keys carry a prefix no raw value above can have, so every raw value is absent from the map.
const raiseMapArb = fc.dictionary(
  fc.stringMatching(/^[A-Z0-9]{1,6}$/).map((k) => `MAP-${k}`),
  fc.constantFrom(...ALL_CLASSES),
  { maxKeys: 5 },
);

const baseArb = fc.constantFrom(...ALL_CLASSES);

function run(base: Class, map: Readonly<Record<string, Class>>, raw: string) {
  const spec = {
    wholeLine: { field: 'W', classMap: { BASE: base } },
    utilitySide: { raiseOnly: [{ field: 'R', classMap: map }] },
  };
  return classifyRecord({ W: 'BASE', R: raw }, spec);
}

function rank(c: Class): number {
  return SEVERITY_ORDER.indexOf(c);
}

describe('Property 5: a raise-only value that names lead or galvanized never leaves the answer milder', () => {
  // Feature: m8-fixes-2, Property 5: A raise-only value that names lead or galvanized never leaves the answer milder
  // **Validates: Requirements 4.3, 4.4, 4.6, 4.9**
  it('lead text absent from the map gives lead over any base', () => {
    fc.assert(
      fc.property(baseArb, raiseMapArb, fc.oneof(leadText, bothText), (base, map, raw) => {
        expect(run(base, map, raw).overall).toBe('lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 5: A raise-only value that names lead or galvanized never leaves the answer milder
  // **Validates: Requirements 4.3, 4.13, 21.1, 21.3, 21.6**
  it('hedged lead text absent from the map lifts a non-lead base to unknown and leaves other bases alone', () => {
    fc.assert(
      fc.property(baseArb, raiseMapArb, hedgedText, (base, map, raw) => {
        const expected: Class = base === 'non-lead' ? 'unknown' : base;
        expect(run(base, map, raw).overall).toBe(expected);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 5: A raise-only value that names lead or galvanized never leaves the answer milder
  // **Validates: Requirements 4.3, 4.4, 4.6, 4.9**
  it('galvanized text absent from the map raises an unknown base and leaves other bases alone', () => {
    fc.assert(
      fc.property(baseArb, raiseMapArb, galvText, (base, map, raw) => {
        const expected: Class = base === 'unknown' ? 'galvanized-requiring-replacement' : base;
        expect(run(base, map, raw).overall).toBe(expected);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 5: A raise-only value that names lead or galvanized never leaves the answer milder
  // **Validates: Requirements 4.3, 4.4, 4.6, 4.9**
  it('text naming neither leaves the class unchanged and shows the value as written', () => {
    fc.assert(
      fc.property(baseArb, raiseMapArb, plainText, (base, map, raw) => {
        const result = run(base, map, raw);
        expect(result.overall).toBe(base);
        const side = result.utilitySide as Exclude<SideResult, 'not-published'>;
        expect(side.parts[0]?.raw).toBe(raw);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 5: A raise-only value that names lead or galvanized never leaves the answer milder
  // **Validates: Requirements 4.3, 4.4, 4.6, 4.9**
  it('the overall class is never milder than the answer without the raise-only part', () => {
    fc.assert(
      fc.property(
        baseArb,
        raiseMapArb,
        fc.oneof(leadText, galvText, bothText, hedgedText, plainText),
        (base, map, raw) => {
          expect(rank(run(base, map, raw).overall)).toBeLessThanOrEqual(rank(base));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
