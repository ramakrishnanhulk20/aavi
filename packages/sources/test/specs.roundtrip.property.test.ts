// Does not cover: a file added to the folder after the registry was generated, or a spec that fails validation.
// It only checks that each registered spec deep-equals the result of parsing that file's own text.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseSpec } from '../src/spec.js';
import { specs } from '../src/specs.js';

const dir = fileURLToPath(new URL('../sources/', import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

describe('registered spec round trip', () => {
  it('finds at least one spec file', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  // Feature: city-as-data, Property 6: The registered spec equals the parsed file (round trip)
  // **Validates: Requirements 3.6**
  it('Property 6: specs.get(key) deep-equals parseSpec(file text)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...files), (file) => {
        const key = file.slice(0, -'.json'.length);
        const parsed = parseSpec(readFileSync(dir + file, 'utf8'));
        expect(specs.get(key)).toEqual(parsed);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
