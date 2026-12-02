// Covers the overall and base class when a side has no official part. It does not cover the side's own
// class (classify.nullSide.property.test.ts) or the spec validator.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import type { Class, SideResult, SourceSpec } from '../src/types.js';
import {
  OFFICIAL_OPTIONS,
  OPTION_RAW,
  RAISE_ONLY_OPTIONS,
  WHOLE_LINE_OPTIONS,
  partForOption,
  type PartOption,
} from './helpers/generators.js';

// Written from the rule, not from the classifier. This is also what the code returned before the fix,
// because the overall class never read a side's own class. Lower is more severe.
const RANK: Record<Class, number> = {
  lead: 0,
  'galvanized-requiring-replacement': 1,
  unknown: 2,
  'non-lead': 3,
};

function expectedBefore(
  whole: PartOption,
  utilOfficial: PartOption,
  utilRaise: PartOption,
  homeOfficial: PartOption,
  homeRaise: PartOption,
): { base: Class; overall: Class } | 'refused' {
  if (whole === 'absent' && (utilOfficial === 'absent' || homeOfficial === 'absent')) return 'refused';
  const officials = [whole, utilOfficial, homeOfficial].filter((o): o is Class => o !== 'absent');
  const raises = [utilRaise, homeRaise].filter((o): o is Class => o !== 'absent');
  let base = officials[0] as Class;
  for (const o of officials) if (RANK[o] < RANK[base]) base = o;
  let overall: Class = base;
  if (raises.includes('lead')) overall = 'lead';
  else if (base === 'unknown' && raises.includes('galvanized-requiring-replacement')) {
    overall = 'galvanized-requiring-replacement';
  }
  return { base, overall };
}

function sideClass(side: SideResult): Class | null | 'not-published' {
  return side === 'not-published' ? side : (side.class as Class | null);
}

describe('Property 14: a null-class side never changes the overall answer', () => {
  it('matches the pre-fix overall and base for every class combination, and nulls the right sides', () => {
    // Feature: m8-fixes, Property 14: A null-class side never changes the overall answer
    // **Validates: Requirements 4.2, 4.6**
    let run = 0;
    let nullSides = 0;
    for (const whole of WHOLE_LINE_OPTIONS)
      for (const utilOfficial of OFFICIAL_OPTIONS)
        for (const utilRaise of RAISE_ONLY_OPTIONS)
          for (const homeOfficial of OFFICIAL_OPTIONS)
            for (const homeRaise of RAISE_ONLY_OPTIONS) {
              const label = JSON.stringify({ whole, utilOfficial, utilRaise, homeOfficial, homeRaise });
              const want = expectedBefore(whole, utilOfficial, utilRaise, homeOfficial, homeRaise);
              if (want === 'refused') continue;
              run++;

              const side = (official: PartOption, raise: PartOption, prefix: string) => {
                const o = partForOption(`${prefix}O`, official);
                const r = partForOption(`${prefix}R`, raise);
                if (!o && !r) return undefined;
                return { ...(o ? { official: o } : {}), ...(r ? { raiseOnly: [r] } : {}) };
              };
              const wholePart = partForOption('whole', whole);
              const utilitySide = side(utilOfficial, utilRaise, 'u');
              const homeSide = side(homeOfficial, homeRaise, 'h');
              const spec: Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'> = {
                ...(wholePart ? { wholeLine: wholePart } : {}),
                ...(utilitySide ? { utilitySide } : {}),
                ...(homeSide ? { homeSide } : {}),
              };
              const row: Record<string, unknown> = {};
              const put = (field: string, option: PartOption) => {
                if (option !== 'absent') row[field] = OPTION_RAW[option];
              };
              put('whole', whole);
              put('uO', utilOfficial);
              put('uR', utilRaise);
              put('hO', homeOfficial);
              put('hR', homeRaise);

              const got = classifyRecord(row, spec);
              expect(got.base, label).toBe(want.base);
              expect(got.overall, label).toBe(want.overall);

              const raiseOnlyUtil = utilOfficial === 'absent' && utilRaise !== 'absent';
              const raiseOnlyHome = homeOfficial === 'absent' && homeRaise !== 'absent';
              if (raiseOnlyUtil) {
                nullSides++;
                expect(sideClass(got.utilitySide), label).toBeNull();
              }
              if (raiseOnlyHome) {
                nullSides++;
                expect(sideClass(got.homeSide), label).toBeNull();
              }
              if (utilOfficial !== 'absent') expect(sideClass(got.utilitySide), label).not.toBeNull();
              if (homeOfficial !== 'absent') expect(sideClass(got.homeSide), label).not.toBeNull();
            }

    expect(run).toBeGreaterThan(0);
    expect(nullSides).toBeGreaterThan(0);
  });
});
