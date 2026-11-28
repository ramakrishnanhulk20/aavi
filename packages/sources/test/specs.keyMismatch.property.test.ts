// Covers only the key check inside register. Spec validation, the bundled registry and specFor lookups are not covered here.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { register } from '../src/specs.js';
import { sourceSpec } from './helpers/generators.js';

describe('register key check', () => {
  // Property 7: A key mismatch between registered name and spec key always throws
  // **Validates: Requirements 3.3**
  it('throws when the registered name differs from spec.key', () => {
    fc.assert(
      fc.property(sourceSpec, fc.string({ maxLength: 20 }), (spec, name) => {
        fc.pre(name !== spec.key);
        expect(() => register([[name, spec]])).toThrow();
      }),
    );
  });

  it('does not throw when the registered name equals spec.key', () => {
    fc.assert(
      fc.property(sourceSpec, (spec) => {
        const map = register([[spec.key, spec]]);
        expect(map.get(spec.key)).toBe(spec);
      }),
    );
  });
});
