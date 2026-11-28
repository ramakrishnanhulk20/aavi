// This file does not cover which lines the diff returns or their order, the
// toward-non-lead flag, or how main prints the lines. It only checks that
// malformed class maps in either version never make the diff throw.
// Property 26: The class change diff never throws.
// **Validates: Requirements 15.11**
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { diffClassMaps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const keyName = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.constantFrom('__proto__', 'constructor', 'toString', 'hasOwnProperty', 'LEAD', ''),
);

const classValue = fc.oneof(
  fc.constantFrom('lead', 'unknown', 'non-lead', 'galvanized'),
  fc.string({ maxLength: 8 }),
  fc.integer(),
  fc.constant(null),
  fc.constant(undefined),
  fc.boolean(),
  fc.array(fc.string(), { maxLength: 3 }),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.string({ maxLength: 4 }), { maxKeys: 2 }),
);

const dictionaryMap = fc.dictionary(keyName, classValue, { maxKeys: 6 });

const classMap = fc.oneof(
  dictionaryMap,
  fc.constant(null),
  fc.constant(undefined),
  fc.string({ maxLength: 10 }),
  fc.integer(),
  fc.boolean(),
  fc.array(classValue, { maxLength: 5 }),
  fc.constant(() => 'lead'),
);

const part = fc.oneof(
  fc.record({ field: fc.string({ maxLength: 6 }), classMap }, { requiredKeys: ['field'] }),
  fc.record({ field: fc.string({ maxLength: 6 }) }),
  fc.constant(null),
  fc.constant(undefined),
  fc.string({ maxLength: 5 }),
  fc.integer(),
  fc.array(fc.string(), { maxLength: 2 }),
);

const side = fc.oneof(
  fc.record(
    { official: part, raiseOnly: fc.oneof(fc.array(part, { maxLength: 3 }), fc.constant(null), fc.string({ maxLength: 4 })) },
    { requiredKeys: [] },
  ),
  fc.constant(null),
  fc.constant(undefined),
  fc.string({ maxLength: 5 }),
  fc.integer(),
  fc.array(part, { maxLength: 2 }),
);

const malformedSpec = fc.oneof(
  fc.record({ wholeLine: part, utilitySide: side, homeSide: side }, { requiredKeys: [] }),
  fc.constant(null),
  fc.constant(undefined),
  fc.string({ maxLength: 6 }),
  fc.integer(),
  fc.boolean(),
  fc.array(fc.anything(), { maxLength: 3 }),
  fc.anything(),
);

const olderVersion = fc.oneof(malformedSpec, fc.constant('none'));

describe('Property 26: the class change diff never throws', () => {
  it('returns an array for any malformed old or new spec', () => {
    fc.assert(
      fc.property(olderVersion, malformedSpec, (oldSpec, newSpec) => {
        const lines = diffClassMaps(oldSpec as SourceSpec | 'none', newSpec as SourceSpec);
        expect(Array.isArray(lines)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns an array when the same malformed spec is on both sides', () => {
    fc.assert(
      fc.property(malformedSpec, (spec) => {
        const lines = diffClassMaps(spec as SourceSpec, spec as SourceSpec);
        expect(Array.isArray(lines)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('does not throw on a getter that throws', () => {
    const hostile = {
      wholeLine: {
        get classMap(): unknown {
          throw new Error('boom');
        },
      },
    } as unknown as SourceSpec;
    expect(Array.isArray(diffClassMaps('none', hostile))).toBe(true);
    expect(Array.isArray(diffClassMaps(hostile, hostile))).toBe(true);
  });
});
