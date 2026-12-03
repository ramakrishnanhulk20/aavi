// Does not cover generated values (leadWord.denial.property.test.ts), hedge words (Requirement 21) or any real city spec.
// These are the named examples of the word rule: digits glued to a word, and a denial that reaches only the next word.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import type { Class } from '../src/types.js';

function raiseOnly(base: Class, raw: string) {
  const spec = {
    wholeLine: { field: 'W', classMap: { BASE: base } },
    utilitySide: { raiseOnly: [{ field: 'R', classMap: { 'MAP-OTHER': 'non-lead' as Class } }] },
  };
  return classifyRecord({ W: 'BASE', R: raw }, spec).overall;
}

describe('C2: a lead word with a digit glued to it still raises', () => {
  it.each(['PB1', 'LEAD2', '3/4LEAD'])('gives lead for %s on a non-lead base', (text) => {
    expect(raiseOnly('non-lead', text)).toBe('lead');
  });

  it.each(['PB1', 'LEAD2', '3/4LEAD'])('gives lead for %s on an unknown base', (text) => {
    expect(raiseOnly('unknown', text)).toBe('lead');
  });
});

describe('C2: a galvanized word with a digit glued to it still raises an unknown base', () => {
  it.each(['GIP1', '1GALV', 'GSLRR2'])('gives galvanized requiring replacement for %s', (text) => {
    expect(raiseOnly('unknown', text)).toBe('galvanized-requiring-replacement');
  });

  it.each(['GIP1', '1GALV', 'GSLRR2'])('leaves a non-lead base alone for %s', (text) => {
    expect(raiseOnly('non-lead', text)).toBe('non-lead');
  });
});

describe('C2: a denial word reaches only the next word', () => {
  it('gives galvanized requiring replacement for NO LEAD, GALVANIZED on an unknown base', () => {
    expect(raiseOnly('unknown', 'NO LEAD, GALVANIZED')).toBe('galvanized-requiring-replacement');
  });

  it.each(['LEAD - NOT REPLACED', 'PB, NO GOOSENECK'])('gives lead for %s', (text) => {
    expect(raiseOnly('non-lead', text)).toBe('lead');
    expect(raiseOnly('unknown', text)).toBe('lead');
  });

  it.each(['NON-LEAD', 'NOT LEAD', 'NO LEAD'])('still raises nothing for %s', (text) => {
    expect(raiseOnly('non-lead', text)).toBe('non-lead');
  });
});
