// Covers official parts only: a raw value missing from the class map. It does not cover raise-only parts
// (classify.raiseOnlyText.property.test.ts) or a value that is listed in the map.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyRecord, engineKeyFor } from '../src/classify.js';
import type { Class, SideRecord, SideResult } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const MAP: Record<string, Class> = {
  Copper: 'non-lead',
  Plastic: 'non-lead',
  Lead: 'lead',
  Galvanized: 'galvanized-requiring-replacement',
  Unknown: 'unknown',
};

const PIECES = [
  'Lead', 'LEAD', 'lead', 'PB', 'Galvanized', 'GALV', 'Galavanized', 'GIP', 'GSLRR',
  'Copper', 'Plastic', 'Gooseneck', '1/2"', 'service line', 'unknown',
];
const SEPARATORS = [' ', '/', '-', ', ', ''];

const absentRaw = fc
  .array(fc.tuple(fc.constantFrom(...PIECES), fc.constantFrom(...SEPARATORS)), { minLength: 1, maxLength: 4 })
  .map((pairs) => pairs.map(([piece, sep]) => piece + sep).join(''))
  .filter((raw) => {
    const key = engineKeyFor(raw);
    return key !== null && !Object.hasOwn(MAP, key);
  });

const wholeSpec = { wholeLine: { field: 'w', classMap: MAP } };
const sidesSpec = {
  utilitySide: { official: { field: 'u', classMap: MAP } },
  homeSide: { official: { field: 'h', classMap: MAP } },
};

function sideClass(side: SideResult): Class | null {
  if (side === 'not-published') throw new Error('side was not published');
  return (side as SideRecord).class;
}

describe('Property 6: an official value absent from its class map always reads unknown', () => {
  it('reads unknown on a whole-line part, whatever lead or galvanized words the text holds', () => {
    // Feature: m8-fixes-2, Property 6: An official value absent from its class map always reads unknown
    // **Validates: Requirements 4.5**
    fc.assert(
      fc.property(absentRaw, (raw) => {
        const got = classifyRecord({ w: raw }, wholeSpec);
        if (got.wholeLine === 'not-published') throw new Error('whole line was not published');
        expect(got.wholeLine.class).toBe('unknown');
        expect(got.wholeLine.raw).toBe(raw);
        expect(got.overall).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads unknown on each side official part, and the overall class is unknown', () => {
    // Feature: m8-fixes-2, Property 6: An official value absent from its class map always reads unknown
    // **Validates: Requirements 4.5**
    fc.assert(
      fc.property(absentRaw, absentRaw, (u, h) => {
        const got = classifyRecord({ u, h }, sidesSpec);
        expect(sideClass(got.utilitySide)).toBe('unknown');
        expect(sideClass(got.homeSide)).toBe('unknown');
        expect(got.overall).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('keeps an unlisted official value unknown beside a listed non-lead one', () => {
    // Feature: m8-fixes-2, Property 6: An official value absent from its class map always reads unknown
    // **Validates: Requirements 4.5**
    fc.assert(
      fc.property(absentRaw, (raw) => {
        const got = classifyRecord({ u: 'Copper', h: raw }, sidesSpec);
        expect(sideClass(got.utilitySide)).toBe('non-lead');
        expect(sideClass(got.homeSide)).toBe('unknown');
        expect(got.overall).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads "LEAD GOOSENECK" unknown when the map does not list it', () => {
    const got = classifyRecord({ w: 'LEAD GOOSENECK' }, wholeSpec);
    expect(got.overall).toBe('unknown');
  });
});
