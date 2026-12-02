// Does not cover Detroit's overall class for any record, the census totals or the lookup path.
// Other Detroit codes are covered by classify.test.ts and the replay tests.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { detroitSpec } from '../src/specs.js';
import type { Class } from '../src/types.js';

const NEW_KEYS: Record<string, Class> = {
  UNK: 'unknown',
  STL: 'unknown',
  EP: 'unknown',
  PU: 'unknown',
  CP: 'non-lead',
  SC: 'non-lead',
};

const utilityMap = detroitSpec.utilitySide?.raiseOnly?.find((p) => p.field === 'PUBLICMATERIAL')?.classMap ?? {};
const homeMap = detroitSpec.homeSide?.raiseOnly?.find((p) => p.field === 'PRIVATEMATERIAL')?.classMap ?? {};

function sideClasses(publicMaterial: unknown, privateMaterial: unknown) {
  const result = classifyRecord(
    {
      FEDERALCLASSIFICATION: 'Non-Lead',
      PUBLICMATERIAL: publicMaterial,
      PRIVATEMATERIAL: privateMaterial,
    },
    detroitSpec,
  );
  const util = result.utilitySide;
  const home = result.homeSide;
  if (util === 'not-published' || home === 'not-published') throw new Error('Detroit publishes both sides');
  // Detroit's sides are raise-only, so a side has no class of its own. The class of each material code is on its part.
  return { utility: util.parts[0]?.class, home: home.parts[0]?.class };
}

describe('Detroit material codes added after 0.7.0', () => {
  for (const [key, expected] of Object.entries(NEW_KEYS)) {
    it(`${key} reads ${expected} on the utility side`, () => {
      expect(sideClasses(key, 'COP').utility).toBe(expected);
    });
    it(`${key} reads ${expected} on the home side`, () => {
      expect(sideClasses('COP', key).home).toBe(expected);
    });
  }

  it('NA is still unlisted and reads unknown on both sides', () => {
    expect(Object.hasOwn(utilityMap, 'NA')).toBe(false);
    expect(Object.hasOwn(homeMap, 'NA')).toBe(false);
    expect(sideClasses('NA', 'NA')).toEqual({ utility: 'unknown', home: 'unknown' });
  });

  it('CP and SC show a side as non-lead exactly as DI and COP do', () => {
    for (const key of ['CP', 'SC']) {
      expect(sideClasses(key, key)).toEqual(sideClasses('DI', 'DI'));
      expect(sideClasses(key, key)).toEqual(sideClasses('COP', 'COP'));
      expect(sideClasses(key, key)).toEqual({ utility: 'non-lead', home: 'non-lead' });
    }
  });

  it('STL reads unknown and is not folded into the class of GI', () => {
    expect(utilityMap['GI']).toBe('galvanized-requiring-replacement');
    expect(utilityMap['STL']).toBe('unknown');
    expect(homeMap['STL']).toBe('unknown');
  });

  it('EP and PU, which are linings, read unknown and not non-lead', () => {
    for (const key of ['EP', 'PU']) {
      expect(utilityMap[key]).toBe('unknown');
      expect(homeMap[key]).toBe('unknown');
    }
  });

  it('the two maps hold the same six additions with the same classes', () => {
    for (const [key, expected] of Object.entries(NEW_KEYS)) {
      expect(utilityMap[key]).toBe(expected);
      expect(homeMap[key]).toBe(expected);
    }
    expect(Object.keys(utilityMap)).toEqual(Object.keys(homeMap));
    expect(utilityMap).toEqual(homeMap);
  });

  it('leaves BR, PCCP, RCP and PO unlisted', () => {
    for (const key of ['BR', 'PCCP', 'RCP', 'PO']) {
      expect(Object.hasOwn(utilityMap, key)).toBe(false);
      expect(Object.hasOwn(homeMap, key)).toBe(false);
    }
  });
});
