// Covers the class of a side that has no official part. It does not cover the overall class
// (classify.nullSideOverall.test.ts), checkSample (sample.nullSide.test.ts) or the web route bodies.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import type { Class, SideRecord, SideResult, SourceSpec } from '../src/types.js';
import { CLASSES, OPTION_RAW, partForOption } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Specish = Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>;

const raiseClasses = fc.array(fc.constantFrom<Class>(...CLASSES), { minLength: 1, maxLength: 3 });

function raiseOnlySide(prefix: string, classes: readonly Class[]) {
  return {
    raiseOnly: classes.map((c, i) => partForOption(`${prefix}${i}`, c)!),
  };
}

function rowFor(prefix: string, classes: readonly Class[], row: Record<string, unknown>): void {
  classes.forEach((c, i) => {
    row[`${prefix}${i}`] = OPTION_RAW[c];
  });
}

function asRecord(side: SideResult): SideRecord {
  if (side === 'not-published') throw new Error('side was not published');
  return side;
}

describe('Property 13: a side with no official part always reads a null class', () => {
  it('gives null on either side and keeps every raw value', () => {
    // Feature: m8-fixes, Property 13: A side with no official part always reads a null class
    // **Validates: Requirements 4.1**
    fc.assert(
      fc.property(raiseClasses, raiseClasses, fc.constantFrom<Class>(...CLASSES), (utilClasses, homeClasses, whole) => {
        const spec: Specish = {
          wholeLine: partForOption('whole', whole)!,
          utilitySide: raiseOnlySide('u', utilClasses),
          homeSide: raiseOnlySide('h', homeClasses),
        };
        const row: Record<string, unknown> = { whole: OPTION_RAW[whole] };
        rowFor('u', utilClasses, row);
        rowFor('h', homeClasses, row);

        const got = classifyRecord(row, spec);
        const util = asRecord(got.utilitySide);
        const home = asRecord(got.homeSide);
        expect(util.class).toBeNull();
        expect(home.class).toBeNull();
        expect(util.parts.map((p) => p.raw)).toEqual(utilClasses.map((c) => OPTION_RAW[c]));
        expect(home.parts.map((p) => p.raw)).toEqual(homeClasses.map((c) => OPTION_RAW[c]));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives null even when every raise-only value reads non-lead', () => {
    const spec: Specish = {
      wholeLine: partForOption('whole', 'unknown')!,
      utilitySide: raiseOnlySide('u', ['non-lead', 'non-lead']),
    };
    const got = classifyRecord({ whole: 'U', u0: 'N', u1: 'N' }, spec);
    expect(asRecord(got.utilitySide).class).toBeNull();
    expect(got.overall).toBe('unknown');
  });

  it('does not give a null class to a side that has an official part', () => {
    const spec: Specish = {
      utilitySide: { official: partForOption('uo', 'non-lead')!, raiseOnly: [partForOption('ur', 'non-lead')!] },
      homeSide: { official: partForOption('ho', 'lead')! },
    };
    const got = classifyRecord({ uo: 'N', ur: 'N', ho: 'L' }, spec);
    expect(asRecord(got.utilitySide).class).toBe('non-lead');
    expect(asRecord(got.homeSide).class).toBe('lead');
  });
});
