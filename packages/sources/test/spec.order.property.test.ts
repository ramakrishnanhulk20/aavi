// Covers only the `order` field of a spec. It does not cover any other field, the registry,
// or how order is used to sort cities.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SpecError, assertValidSpec, parseSpec } from '../src/spec.js';
import { sourceSpec } from './helpers/generators.js';

const badOrder: fc.Arbitrary<unknown> = fc.oneof(
  fc.integer({ min: -1_000_000, max: 0 }),
  fc.integer({ min: 10000, max: 10_000_000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }).filter((n) => !Number.isInteger(n) || n < 1 || n > 9999),
  fc.double({ min: 1, max: 9999, noNaN: true }).filter((n) => !Number.isInteger(n)),
  fc.constantFrom(NaN, Infinity, -Infinity, -0, 0, 0.5, 1.5, 9999.5, 10000),
  fc.string(),
  fc.integer({ min: 1, max: 9999 }).map(String),
  fc.constant(null),
  fc.boolean(),
  fc.constant([]),
  fc.constant({}),
);

const goodOrder = fc.integer({ min: 1, max: 9999 });

function orderFailure(run: () => unknown): SpecError | undefined {
  try {
    run();
  } catch (e) {
    if (e instanceof SpecError) return e;
    throw e;
  }
  return undefined;
}

describe('Property 1: order field validation is total and correct', () => {
  /** **Validates: Requirements 1.2, 1.3, 1.6** */
  it('rejects every non-whole or out-of-range order with a SpecError on `order`', () => {
    fc.assert(
      fc.property(sourceSpec, badOrder, (spec, order) => {
        const err = orderFailure(() => assertValidSpec({ ...spec, order }));
        expect(err).toBeInstanceOf(SpecError);
        expect(err?.field).toBe('order');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 1.2, 1.3, 1.6** */
  it('accepts every whole order from 1 to 9999', () => {
    fc.assert(
      fc.property(sourceSpec, goodOrder, (spec, order) => {
        expect(() => assertValidSpec({ ...spec, order })).not.toThrow();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /** **Validates: Requirements 1.2, 1.3, 1.6** */
  it('gives the same verdict through parseSpec for values JSON can carry', () => {
    fc.assert(
      fc.property(sourceSpec, fc.oneof(goodOrder, badOrder), (spec, order) => {
        const text = JSON.stringify({ ...spec, order });
        const expectedGood = typeof order === 'number' && Number.isInteger(order) && order >= 1 && order <= 9999;
        const err = orderFailure(() => parseSpec(text));
        if (expectedGood) {
          expect(err).toBeUndefined();
        } else {
          expect(err).toBeInstanceOf(SpecError);
          expect(err?.field).toBe('order');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
