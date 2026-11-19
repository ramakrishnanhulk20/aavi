// Does not cover generated rows or specs, which record.property.test.ts covers.
// Does not cover lookup, the live Feed or the real city specs beyond one Detroit row.
import { describe, expect, it } from 'vitest';
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import { detroitSpec } from '../src/specs.js';
import type { Class, Part, PartResult, Side, SideRecord } from '../src/types.js';

const CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

function part(field: string): Part {
  const classMap: Record<string, Class> = {};
  for (const c of CLASSES) classMap[`${field}:${c}`] = c;
  return { field, classMap };
}

const whole = part('whole');
const utility: Side = { official: part('utility') };
const home: Side = { official: part('home') };

function value(field: string, c: Class): string {
  return `${field}:${c}`;
}

function official(field: string, raw: unknown, c: Class): PartResult {
  return { field, role: 'official', raw, class: c };
}

function sideOf(field: string, raw: unknown, c: Class): SideRecord {
  return { class: c, parts: [official(field, raw, c)] };
}

describe('classifyRecord examples', () => {
  it('gives the most severe declared part for all 100 combinations', () => {
    let count = 0;
    for (const w of CLASSES) {
      for (let u = 0; u <= 4; u++) {
        for (let h = 0; h <= 4; h++) {
          const uClass = CLASSES[u];
          const hClass = CLASSES[h];
          const row = {
            whole: value('whole', w),
            utility: uClass ? value('utility', uClass) : 'ignored',
            home: hClass ? value('home', hClass) : 'ignored',
          };
          const spec = {
            wholeLine: whole,
            ...(uClass ? { utilitySide: utility } : {}),
            ...(hClass ? { homeSide: home } : {}),
          };
          const declared: Class[] = [w];
          if (uClass) declared.push(uClass);
          if (hClass) declared.push(hClass);
          const expected = SEVERITY_ORDER.find((c) => declared.includes(c));

          const result = classifyRecord(row, spec);
          expect(result.overall).toBe(expected);
          expect(result.wholeLine).toEqual(official('whole', row.whole, w));
          if (uClass) {
            expect(result.utilitySide).toEqual(sideOf('utility', row.utility, uClass));
          } else {
            expect(result.utilitySide).toBe('not-published');
          }
          if (hClass) {
            expect(result.homeSide).toEqual(sideOf('home', row.home, hClass));
          } else {
            expect(result.homeSide).toBe('not-published');
          }
          count++;
        }
      }
    }
    expect(count).toBe(100);
  });

  it('ranks unknown above non-lead', () => {
    const row = { whole: 'whole:non-lead', utility: 'utility:unknown', home: 'home:non-lead' };
    const result = classifyRecord(row, { wholeLine: whole, utilitySide: utility, homeSide: home });
    expect(result.overall).toBe('unknown');
  });

  it('reads a declared side with a missing field as raw null and unknown', () => {
    const row = { whole: 'whole:non-lead', home: 'home:non-lead' };
    const result = classifyRecord(row, { wholeLine: whole, utilitySide: utility, homeSide: home });
    expect(result.utilitySide).toEqual(sideOf('utility', null, 'unknown'));
    expect(result.overall).toBe('unknown');
  });

  it('does not let an inherited property fill a missing field', () => {
    const row = Object.create({ utility: 'utility:non-lead' }) as object;
    Object.assign(row, { whole: 'whole:non-lead' });
    const result = classifyRecord(row, { wholeLine: whole, utilitySide: utility });
    expect(result.utilitySide).toEqual(sideOf('utility', null, 'unknown'));
    expect(result.overall).toBe('unknown');
  });

  it('keeps a null raw value as null', () => {
    const result = classifyRecord({ whole: null }, { wholeLine: whole });
    expect(result.wholeLine).toEqual(official('whole', null, 'unknown'));
    expect(result.wholeLine !== 'not-published' && result.wholeLine.raw).toBeNull();
    expect(result.overall).toBe('unknown');
  });

  it('marks undeclared sides not-published on the Detroit spec', () => {
    const result = classifyRecord({}, { wholeLine: detroitSpec.wholeLine });
    expect(result.utilitySide).toBe('not-published');
    expect(result.homeSide).toBe('not-published');
    expect(result.overall).toBe('unknown');
  });

  it('throws TypeError for a row that is not an object', () => {
    const spec = { wholeLine: whole };
    for (const row of [null, undefined, 'text', 7, true, [], [{ whole: 'whole:lead' }]]) {
      expect(() => classifyRecord(row, spec)).toThrow(TypeError);
    }
  });
});
