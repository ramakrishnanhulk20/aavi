// Covers the classifier's overall rule and the validator's side rules only.
// It does not read values outside the four listed raw values, and it makes no network call.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { assertValidSpec } from '../src/spec.js';
import type { Class, SourceSpec } from '../src/types.js';
import {
  OFFICIAL_OPTIONS,
  OPTION_RAW,
  RAISE_ONLY_OPTIONS,
  WHOLE_LINE_OPTIONS,
  partForOption,
  type PartOption,
} from './helpers/generators.js';

// Written from the requirement text, not from the classifier. Lower is more severe.
const RANK: Record<Class, number> = {
  lead: 0,
  'galvanized-requiring-replacement': 1,
  unknown: 2,
  'non-lead': 3,
};

interface Combo {
  whole: PartOption;
  utilOfficial: PartOption;
  utilRaise: PartOption;
  homeOfficial: PartOption;
  homeRaise: PartOption;
}

function oracle(c: Combo): { refused: true } | { refused: false; base: Class; overall: Class } {
  const wholeDeclared = c.whole !== 'absent';
  // Requirement 3.7 and 1.7: no whole-line class means both side officials must exist.
  if (!wholeDeclared && (c.utilOfficial === 'absent' || c.homeOfficial === 'absent')) {
    return { refused: true };
  }
  const officials = [c.whole, c.utilOfficial, c.homeOfficial].filter((o): o is Class => o !== 'absent');
  const raises = [c.utilRaise, c.homeRaise].filter((o): o is Class => o !== 'absent');
  let base = officials[0] as Class;
  for (const o of officials) if (RANK[o] < RANK[base]) base = o;
  let overall: Class = base;
  if (raises.includes('lead')) overall = 'lead';
  else if (base === 'unknown' && raises.includes('galvanized-requiring-replacement')) {
    overall = 'galvanized-requiring-replacement';
  }
  return { refused: false, base, overall };
}

function buildSpec(c: Combo): SourceSpec {
  const side = (official: PartOption, raise: PartOption, prefix: string) => {
    const o = partForOption(`${prefix}Official`, official);
    const r = partForOption(`${prefix}Raise`, raise);
    if (!o && !r) return undefined;
    return { ...(o ? { official: o } : {}), ...(r ? { raiseOnly: [r] } : {}) };
  };
  const whole = partForOption('whole', c.whole);
  const utilitySide = side(c.utilOfficial, c.utilRaise, 'util');
  const homeSide = side(c.homeOfficial, c.homeRaise, 'home');
  return {
    key: 'testcity',
    name: 'Test City Water',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: 'https://example.org/lead',
    dialect: 'arcgis',
    endpoint: 'https://example.org/arcgis/rest/services/lead/FeatureServer/0',
    locality: { city: 'Testville', state: 'TS', stateFips: '99', placeGeoids: ['9900001'] },
    addressField: 'addr',
    addressPattern: 'prefix',
    asOf: { kind: 'none' },
    ...(whole ? { wholeLine: whole } : {}),
    ...(utilitySide ? { utilitySide } : {}),
    ...(homeSide ? { homeSide } : {}),
  };
}

function buildRow(c: Combo): Record<string, unknown> {
  const row: Record<string, unknown> = { addr: '2 Woodward Ave, Detroit' };
  const put = (field: string, option: PartOption) => {
    if (option !== 'absent') row[field] = OPTION_RAW[option];
  };
  put('whole', c.whole);
  put('utilOfficial', c.utilOfficial);
  put('utilRaise', c.utilRaise);
  put('homeOfficial', c.homeOfficial);
  put('homeRaise', c.homeRaise);
  return row;
}

describe('every combination of whole-line, official and raise-only options', () => {
  it('matches the oracle in all of them', () => {
    const expected =
      WHOLE_LINE_OPTIONS.length *
      OFFICIAL_OPTIONS.length *
      RAISE_ONLY_OPTIONS.length *
      OFFICIAL_OPTIONS.length *
      RAISE_ONLY_OPTIONS.length;
    let run = 0;
    let refusedCount = 0;

    for (const whole of WHOLE_LINE_OPTIONS)
      for (const utilOfficial of OFFICIAL_OPTIONS)
        for (const utilRaise of RAISE_ONLY_OPTIONS)
          for (const homeOfficial of OFFICIAL_OPTIONS)
            for (const homeRaise of RAISE_ONLY_OPTIONS) {
              const c: Combo = { whole, utilOfficial, utilRaise, homeOfficial, homeRaise };
              const label = JSON.stringify(c);
              const spec = buildSpec(c);
              const row = buildRow(c);
              const want = oracle(c);
              run++;

              if (want.refused) {
                refusedCount++;
                expect(() => assertValidSpec(spec), label).toThrow();
                expect(() => classifyRecord(row, spec), label).toThrow();
                continue;
              }

              expect(() => assertValidSpec(spec), label).not.toThrow();
              const got = classifyRecord(row, spec);
              expect(got.base, label).toBe(want.base);
              expect(got.overall, label).toBe(want.overall);
              // Never milder than any official part (Requirement 3.6).
              expect(RANK[got.overall], label).toBeLessThanOrEqual(RANK[got.base]);
              // A side with neither official nor raise-only is undeclared (Requirement 3.8).
              const utilDeclared = c.utilOfficial !== 'absent' || c.utilRaise !== 'absent';
              const homeDeclared = c.homeOfficial !== 'absent' || c.homeRaise !== 'absent';
              expect(got.utilitySide === 'not-published', label).toBe(!utilDeclared);
              expect(got.homeSide === 'not-published', label).toBe(!homeDeclared);
              expect(got.wholeLine === 'not-published', label).toBe(c.whole === 'absent');
            }

    expect(run).toBe(expected);
    expect(run).toBe(3125);
    expect(refusedCount).toBeGreaterThan(0);
  });
});
