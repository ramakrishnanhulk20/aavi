// Does not cover what each new code reads as on its own side (detroit.materials.test.ts), lookup or census behaviour.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classifyRecord } from '../src/classify.js';
import { detroitSpec } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const frozen = JSON.parse(
  readFileSync(fileURLToPath(new URL('./helpers/frozenDetroit.json', import.meta.url)), 'utf8'),
) as SourceSpec;

const OLD_CODES = ['PB', 'GI', 'COP', 'Copper', 'CI', 'DI', 'PVC', 'PE', 'HDPE', 'AC', 'BS'];
const NEW_CODES = ['UNK', 'STL', 'EP', 'PU', 'CP', 'SC'];
const WHOLE_LINE = ['Lead', 'Galvanized', 'Lead Status Unknown', 'Non-Lead'];

const material = fc.oneof(
  fc.constantFrom(...OLD_CODES),
  fc.constantFrom(...NEW_CODES),
  fc.constant('NA'),
  fc.string({ maxLength: 12 }),
  fc.constantFrom(null, undefined, '', ' '),
);

const wholeLineValue = fc.oneof(
  fc.constantFrom(...WHOLE_LINE),
  fc.string({ maxLength: 12 }),
  fc.constantFrom(null, undefined, ''),
);

const row = fc.record({
  FEDERALCLASSIFICATION: wholeLineValue,
  PUBLICMATERIAL: material,
  PRIVATEMATERIAL: material,
});

describe('Detroit classes under the new material codes', () => {
  // Feature: address-match, Property 17: No Detroit record's class changes under the new material codes
  // **Validates: Requirements 12.8**
  it('gives the same overall and base class as the frozen 0.7.0 spec', () => {
    fc.assert(
      fc.property(row, (r) => {
        const now = classifyRecord(r, detroitSpec);
        const before = classifyRecord(r, frozen);
        expect(now.overall).toBe(before.overall);
        expect(now.base).toBe(before.base);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
