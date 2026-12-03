// Does not cover generated values (classify.raiseOnlyText.property.test.ts) or the real city specs.
// These are the named examples: one unseen lead phrase on a raise-only part and on an official part.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import type { Class, SideRecord, SideResult } from '../src/types.js';

function sideOf(side: SideResult): SideRecord {
  if (side === 'not-published') throw new Error('side was not published');
  return side as SideRecord;
}

function raiseOnly(base: Class, raw: string, map: Record<string, Class> = { 'MAP-OTHER': 'non-lead' }) {
  const spec = {
    wholeLine: { field: 'W', classMap: { BASE: base } },
    utilitySide: { raiseOnly: [{ field: 'R', classMap: map }] },
  };
  return classifyRecord({ W: 'BASE', R: raw }, spec);
}

describe('a raise-only value that is not in its class map', () => {
  it('raises a non-lead base to lead when it reads LEAD GOOSENECK', () => {
    expect(raiseOnly('non-lead', 'LEAD GOOSENECK').overall).toBe('lead');
  });

  it('raises an unknown base to lead', () => {
    expect(raiseOnly('unknown', 'LEAD GOOSENECK').overall).toBe('lead');
  });

  it('raises an unknown base to galvanized when it names galvanized', () => {
    expect(raiseOnly('unknown', 'GALV GOOSENECK').overall).toBe('galvanized-requiring-replacement');
  });

  it('leaves a non-lead base alone when it names galvanized', () => {
    expect(raiseOnly('non-lead', 'GALV GOOSENECK').overall).toBe('non-lead');
  });

  it('leaves the class alone and shows the value as written when it names neither', () => {
    const got = raiseOnly('non-lead', 'Copper Gooseneck');
    expect(got.overall).toBe('non-lead');
    expect(sideOf(got.utilitySide).parts[0]?.raw).toBe('Copper Gooseneck');
  });
});

describe('an official value with the same text', () => {
  it('stays unknown when it is not in its class map', () => {
    const map: Record<string, Class> = { OTHER: 'non-lead' };
    const spec = {
      utilitySide: { official: { field: 'U', classMap: map } },
      homeSide: { official: { field: 'H', classMap: map } },
    };
    const got = classifyRecord({ U: 'LEAD GOOSENECK', H: 'OTHER' }, spec);
    expect(sideOf(got.utilitySide).class).toBe('unknown');
    expect(got.overall).toBe('unknown');
  });
});
