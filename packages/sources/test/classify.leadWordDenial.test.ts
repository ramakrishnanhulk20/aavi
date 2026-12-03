// Does not cover generated values (leadWord.denial.property.test.ts), galvanized words, or any city but St. Louis.
// These are the named examples for the denial rule: only NON, NOT, NO and UNLIKELY stop a lead name from raising.
// A hedge word (LIKELY, COULD, UNKNOWN) lifts a non-lead base to unknown, not to lead (Requirement 21).
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { specFor } from '../src/specs.js';
import type { SideRecord, SideResult, SourceSpec } from '../src/types.js';

const spec = specFor('stlouis') as SourceSpec;

function sideOf(side: SideResult): SideRecord {
  if (side === 'not-published') throw new Error('side was not published');
  return side as SideRecord;
}

// Both official codes and both material codes read non-lead (2 and 81), then one raise-only field is replaced.
function withUtilityMaterial(text: string) {
  return classifyRecord({ utilstatus: 2, custstatus: 2, utilmaterial: text, custmaterial: 81 }, spec);
}

describe('C2: a raise-only value that names lead with a hedge word', () => {
  it.each(['LIKELY LEAD', 'LEAD, STATUS UNKNOWN', 'COULD BE LEAD'])('lifts a non-lead base to unknown for %s', (text) => {
    const got = withUtilityMaterial(text);
    expect(sideOf(got.utilitySide).class).toBe('unknown');
    expect(got.overall).toBe('unknown');
  });
});

describe('C1: a raise-only value that names lead with a denial word', () => {
  it('starts from a non-lead base', () => {
    expect(withUtilityMaterial('81').overall).toBe('non-lead');
  });

  it.each(['NON-LEAD', 'NOT LEAD', 'NO LEAD'])('leaves the answer unchanged for %s', (text) => {
    const got = withUtilityMaterial(text);
    expect(got.overall).toBe('non-lead');
    expect(sideOf(got.utilitySide).class).toBe('non-lead');
  });
});

describe('C1: the raw value shown', () => {
  it.each(['LIKELY LEAD', 'LEAD, STATUS UNKNOWN', 'COULD BE LEAD', 'NON-LEAD', 'NOT LEAD', 'NO LEAD'])(
    'equals the text the city wrote for %s',
    (text) => {
      const part = sideOf(withUtilityMaterial(text).utilitySide).parts.find((p) => p.field === 'utilmaterial');
      expect(part?.raw).toBe(text);
    },
  );
});

describe('C1: an official value with the same text', () => {
  it.each(['LIKELY LEAD', 'LEAD, STATUS UNKNOWN', 'COULD BE LEAD'])('stays unknown for %s', (text) => {
    const got = classifyRecord({ utilstatus: text, custstatus: 2, utilmaterial: 81, custmaterial: 81 }, spec);
    expect(sideOf(got.utilitySide).class).toBe('unknown');
    expect(got.overall).toBe('unknown');
  });
});
