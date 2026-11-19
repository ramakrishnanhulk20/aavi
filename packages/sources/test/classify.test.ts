// Does not cover overallClass, lookup or census use of the classifier.
// The property tests in classify.property.test.ts cover generated inputs.
import { describe, expect, it } from 'vitest';
import { classify, classifyRecord } from '../src/classify.js';
import { detroitSpec } from '../src/specs.js';

const map = detroitSpec.wholeLine?.classMap ?? {};
const keys = Object.keys(map);

describe('classifyRecord examples', () => {
  it('returns the five fields with raw values untouched', () => {
    const row = {
      FEDERALCLASSIFICATION: 'Lead Status Unknown',
      PUBLICMATERIAL: 'COP',
      PRIVATEMATERIAL: null,
    };
    const result = classifyRecord(row, detroitSpec);
    expect(Object.keys(result).sort()).toEqual(['base', 'homeSide', 'overall', 'utilitySide', 'wholeLine']);
    expect(result.base).toBe('unknown');
    expect(result.overall).toBe('unknown');
    expect(result.wholeLine).toEqual({
      field: 'FEDERALCLASSIFICATION',
      role: 'official',
      raw: 'Lead Status Unknown',
      class: 'unknown',
    });
    expect(result.homeSide).toEqual({
      class: 'unknown',
      parts: [{ field: 'PRIVATEMATERIAL', role: 'raise-only', raw: null, class: 'unknown' }],
    });
  });

  it('lets a raise-only lead make the answer lead while base stays put', () => {
    const result = classifyRecord(
      { FEDERALCLASSIFICATION: 'Non-Lead', PUBLICMATERIAL: 'PB', PRIVATEMATERIAL: 'COP' },
      detroitSpec,
    );
    expect(result.base).toBe('non-lead');
    expect(result.overall).toBe('lead');
  });

  it('gives null for a property the row does not have, and ignores inherited ones', () => {
    const result = classifyRecord({ FEDERALCLASSIFICATION: 'Non-Lead' }, detroitSpec);
    expect(result.homeSide).toMatchObject({ parts: [{ field: 'PRIVATEMATERIAL', raw: null }] });
    const inherited = Object.create({ FEDERALCLASSIFICATION: 'Lead' }) as object;
    expect(classifyRecord(inherited, detroitSpec).wholeLine).toMatchObject({ raw: null, class: 'unknown' });
  });

  it('marks an undeclared side as not-published', () => {
    const spec = { wholeLine: detroitSpec.wholeLine };
    const result = classifyRecord({ FEDERALCLASSIFICATION: 'Lead' }, spec);
    expect(result.utilitySide).toBe('not-published');
    expect(result.homeSide).toBe('not-published');
  });

  it('throws one fixed error for any row that is not a plain object', () => {
    const messages = new Set<string>();
    for (const row of [null, undefined, 'Lead', 7, true, [], [{}]]) {
      try {
        classifyRecord(row, detroitSpec);
        expect.unreachable();
      } catch (error) {
        messages.add((error as Error).message);
      }
    }
    expect(messages.size).toBe(1);
  });

  it('throws when there is no official part, or a side official is missing without a whole line', () => {
    expect(() => classifyRecord({}, {})).toThrow();
    const part = { field: 'A', classMap: { x: 'lead' as const } };
    expect(() => classifyRecord({ A: 'x' }, { utilitySide: { official: part } })).toThrow();
  });
});

describe('whole-number reading', () => {
  const numeric = { '2': 'lead', '0': 'non-lead' } as const;

  it('reads a whole number by its decimal text', () => {
    expect(classify(2, numeric)).toBe('lead');
    expect(classify(0, numeric)).toBe('non-lead');
  });

  it('gives unknown for fractions, NaN, infinities, negative zero, booleans and "2.0"', () => {
    for (const value of [2.5, NaN, Infinity, -Infinity, -0, true, '2.0']) {
      expect(classify(value, numeric)).toBe('unknown');
    }
  });
});

describe('classify examples', () => {
  it('maps each listed key to its class', () => {
    expect(classify('Lead', map)).toBe('lead');
    expect(classify('Galvanized', map)).toBe('galvanized-requiring-replacement');
    expect(classify('Lead Status Unknown', map)).toBe('unknown');
    expect(classify('Non-Lead', map)).toBe('non-lead');
  });

  it('malformed live values and key-plus-LEAD all give unknown', () => {
    for (const value of ['Err:508', '#REF!', 'un?known', 'COPPER/LEAD']) {
      expect(classify(value, map)).toBe('unknown');
    }
    for (const key of keys) {
      expect(classify(`${key} LEAD`, map)).toBe('unknown');
    }
  });

  it('gives unknown for null, undefined, numbers, booleans, symbols and objects', () => {
    for (const value of [null, undefined, 0, 1, true, false, Symbol('Lead'), {}, [], { Lead: 1 }]) {
      expect(classify(value, map)).toBe('unknown');
    }
  });

  it('gives unknown for empty and whitespace-only strings', () => {
    for (const value of ['', ' ', '\t', '\r\n', ' \n\t\r ']) {
      expect(classify(value, map)).toBe('unknown');
    }
  });

  it('gives unknown for every input when the map is empty', () => {
    for (const value of ['Lead', 'Non-Lead', '', null, 'constructor']) {
      expect(classify(value, {})).toBe('unknown');
    }
  });

  it('does not resolve prototype names', () => {
    for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(classify(value, map)).toBe('unknown');
      expect(classify(value, {})).toBe('unknown');
    }
  });

  it('keeps a key unknown when padded with U+00A0', () => {
    expect(classify('\u00A0Non-Lead\u00A0', map)).toBe('unknown');
    expect(classify('Lead\u00A0', map)).toBe('unknown');
    expect(classify('Non-\u00A0Lead', map)).toBe('unknown');
  });

  it('is case sensitive', () => {
    expect(classify('lead', map)).toBe('unknown');
    expect(classify('NON-LEAD', map)).toBe('unknown');
  });

  it('trims each of space, tab, carriage return and line feed on its own', () => {
    for (const pad of [' ', '\t', '\r', '\n']) {
      expect(classify(`${pad}Lead${pad}`, map)).toBe('lead');
      expect(classify(`${pad}${pad}Non-Lead`, map)).toBe('non-lead');
    }
    expect(classify('Lead\n\t', map)).toBe('lead');
    expect(classify(' \r\nNon-Lead \t', map)).toBe('non-lead');
  });

  it('gives unknown for a null, undefined, array or non-object map', () => {
    const bad: unknown[] = [null, undefined, ['Lead'], 'Lead', 0, true];
    for (const badMap of bad) {
      expect(classify('Lead', badMap)).toBe('unknown');
    }
  });

  it('gives unknown when the mapped value is not a Class', () => {
    const odd: Record<string, unknown> = {
      a: 'Lead',
      b: 'LEAD',
      c: '',
      d: 1,
      e: null,
      f: undefined,
      g: ['lead'],
      h: { class: 'lead' },
    };
    for (const key of Object.keys(odd)) {
      expect(classify(key, odd)).toBe('unknown');
    }
    expect(classify('x', { x: 'lead' })).toBe('lead');
  });
});
