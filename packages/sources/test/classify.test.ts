// Does not cover how lookup or census use the classifier, or the property tests in classify.property.test.ts.
import { describe, expect, it } from 'vitest';
import { classify } from '../src/classify.js';
import { detroitSpec } from '../src/spec.js';

const spec = detroitSpec;
const keys = Object.keys(spec.classMap);

describe('classify examples', () => {
  it('maps each listed key to its class', () => {
    expect(classify('Lead', spec)).toBe('lead');
    expect(classify('Galvanized', spec)).toBe('galvanized-requiring-replacement');
    expect(classify('Lead Status Unknown', spec)).toBe('unknown');
    expect(classify('Non-Lead', spec)).toBe('non-lead');
  });

  it('malformed live values and key-plus-LEAD all give unknown', () => {
    for (const value of ['Err:508', '#REF!', 'un?known', 'COPPER/LEAD']) {
      expect(classify(value, spec)).toBe('unknown');
    }
    for (const key of keys) {
      expect(classify(`${key} LEAD`, spec)).toBe('unknown');
    }
  });

  it('gives unknown for null, undefined, numbers, booleans and objects', () => {
    for (const value of [null, undefined, 0, 1, true, false, {}, [], { Lead: 1 }]) {
      expect(classify(value, spec)).toBe('unknown');
    }
  });

  it('gives unknown for empty and whitespace-only strings', () => {
    for (const value of ['', ' ', '\t', '\r\n', ' \n\t\r ']) {
      expect(classify(value, spec)).toBe('unknown');
    }
  });

  it('gives unknown for every input when classMap is empty', () => {
    const empty = { classMap: {} };
    for (const value of ['Lead', 'Non-Lead', '', null, 'constructor']) {
      expect(classify(value, empty)).toBe('unknown');
    }
  });

  it('does not resolve prototype names', () => {
    for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(classify(value, spec)).toBe('unknown');
    }
  });

  it('keeps a key unknown when padded with U+00A0', () => {
    expect(classify('\u00A0Non-Lead\u00A0', spec)).toBe('unknown');
    expect(classify('Lead\u00A0', spec)).toBe('unknown');
  });

  it('is case sensitive', () => {
    expect(classify('lead', spec)).toBe('unknown');
    expect(classify('NON-LEAD', spec)).toBe('unknown');
  });

  it('trims space, tab, carriage return and line feed around a key', () => {
    expect(classify('Lead\n\t', spec)).toBe('lead');
    expect(classify(' \r\nNon-Lead \t', spec)).toBe('non-lead');
  });
});
