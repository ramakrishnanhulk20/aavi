// Does not cover generated values (classify.hedgedLead.property.test.ts), official parts, or any city but Dallas and nys.
// These are the named examples for Requirement 21: a hedged lead name in a raise-only part lifts a non-lead base to unknown and lowers nothing.
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';

const dallas = specFor('dallas') as SourceSpec;
const nys = specFor('nys') as SourceSpec;

// Every Dallas status reads the same class, then the utility material is replaced.
function dallasRow(whole: string, status: number, utilmaterial: string) {
  return classifyRecord(
    { bothsidesstatus: whole, utilstatus: status, custstatus: status, utilmaterial, custmaterial: 'Non-Lead - Copper' },
    dallas,
  );
}

describe('Dallas, every status non-lead', () => {
  it.each(['Unknown - Likely Lead', 'UNKNOWN - LIKELY LEAD'])('answers unknown for utilmaterial %s', (text) => {
    expect(dallasRow('Non-Lead', 2, text).overall).toBe('unknown');
  });

  it('answers non-lead when the material says non-lead', () => {
    expect(dallasRow('Non-Lead', 2, 'Non-Lead - Copper').overall).toBe('non-lead');
  });
});

describe('nys, sl_category non-lead', () => {
  it('answers unknown for current_public_side_sl "Unknown but could be lead"', () => {
    const row = {
      sl_category: 'non-lead',
      current_public_side_sl: 'Unknown but could be lead',
      customer_sl_material: 'Copper',
    };
    expect(classifyRecord(row, nys).overall).toBe('unknown');
  });
});

describe('a hedged value never lowers a worse base', () => {
  it('keeps lead', () => {
    expect(dallasRow('Lead', 1, 'UNKNOWN - LIKELY LEAD').overall).toBe('lead');
  });

  it('keeps galvanized requiring replacement', () => {
    expect(dallasRow('Galvanized Requiring Replacement', 3, 'UNKNOWN - LIKELY LEAD').overall).toBe(
      'galvanized-requiring-replacement',
    );
  });

  it('keeps unknown', () => {
    expect(dallasRow('Unknown', 0, 'UNKNOWN - LIKELY LEAD').overall).toBe('unknown');
  });
});
