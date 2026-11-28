// Does not cover: how the registry is built from files, spec validation, or
// non-string keys. It only checks that lookup by name ignores the prototype chain.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { specFor, specs } from '../src/specs.js';

const inheritedNames = [
  ...Object.getOwnPropertyNames(Object.prototype),
  ...Object.getOwnPropertyNames(Function.prototype),
  ...Object.getOwnPropertyNames(Array.prototype),
];

describe('specFor and inherited names', () => {
  // Feature: city-as-data, Property 8: specFor never resolves an inherited name
  // **Validates: Requirements 3.4**
  it('returns undefined for Object.prototype names', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(inheritedNames).toContain(name);
    }
    fc.assert(
      fc.property(fc.constantFrom(...inheritedNames), (name) => {
        if (specs.has(name)) return;
        expect(specFor(name)).toBeUndefined();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns undefined for any string that is not a registered key', () => {
    fc.assert(
      fc.property(fc.string(), (name) => {
        fc.pre(!specs.has(name));
        expect(specFor(name)).toBeUndefined();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns the registered spec for every registered key', () => {
    expect(specs.size).toBeGreaterThan(0);
    fc.assert(
      fc.property(fc.constantFrom(...specs.keys()), (key) => {
        expect(specFor(key)).toBe(specs.get(key));
        expect(specFor(key)?.key).toBe(key);
      }),
    );
  });
});
