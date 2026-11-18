// Does not cover classifyRecord, overallClass, lookup or census use of the classifier.
// The property tests in classify.property.test.ts cover generated inputs.
import { describe, expect, it } from 'vitest';
import { classify } from '../src/classify.js';
import { detroitSpec } from '../src/spec.js';

const map = detroitSpec.wholeLine.classMap;
const keys = Object.keys(map);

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
