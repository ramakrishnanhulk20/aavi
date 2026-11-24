// Covers only cityField, timeoutMs and the JSON round trip of generated specs.
// It does not cover the other validator rules, the shipped city files or any network call.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { declaredParts } from '../src/parts.js';
import { assertValidSpec, parseSpec, SpecError } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec, specFieldName } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;

const withoutOptional = (spec: SourceSpec): Record<string, unknown> => {
  const { cityField: _c, timeoutMs: _t, ...rest } = spec;
  return rest;
};

const usedNames = (spec: SourceSpec): Set<string> => {
  const names = new Set<string>([spec.addressField]);
  if (spec.exclude) names.add(spec.exclude.field);
  if (spec.asOf.kind === 'row-field') names.add(spec.asOf.field);
  for (const d of declaredParts(spec)) names.add(d.part.field);
  return names;
};

const outcome = (spec: unknown): { ok: true } | { ok: false; error: SpecError } => {
  try {
    assertValidSpec(spec);
    return { ok: true };
  } catch (error) {
    if (error instanceof SpecError) return { ok: false, error };
    throw error;
  }
};

const badTimeouts: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(999, 30001, 1.5, '30000', '1000', -1, -5000, 0, NaN, Infinity, -Infinity, null, true, false, [], {}),
  fc.integer({ min: -100000, max: 999 }),
  fc.integer({ min: 30001, max: 1000000 }),
  fc.double({ noInteger: true, min: 1000, max: 30000 }),
  fc.string(),
);

const badCityFields: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(null, true, 0, 42, [], {}, '', ' ', '1abc', '_abc', 'a b', 'a-b', "a'b", 'a.b', 'a;b', 'a"b', 'a=b'),
  fc.string({ maxLength: 40 }).filter((s) => !IDENTIFIER.test(s)),
  fc.integer(),
  fc.string({ minLength: 2049, maxLength: 2060, unit: fc.constantFrom('a', 'b') }),
);

describe('spec validator, cityField and timeoutMs', () => {
  it('accepts a cityField only when it is a plain identifier', () => {
    // Feature: arcgis-cities, Property 8: The validator accepts cityField and timeoutMs only in their allowed forms
    // Validates: Requirements 1.1, 1.2, 1.3, 1.4, 5.1, 5.2, 13.5
    fc.assert(
      fc.property(sourceSpec, specFieldName, (spec, name) => {
        fc.pre(!usedNames(spec).has(name));
        expect(outcome({ ...withoutOptional(spec), cityField: name }).ok).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
    fc.assert(
      fc.property(sourceSpec, badCityFields, (spec, bad) => {
        const result = outcome({ ...withoutOptional(spec), cityField: bad });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.field.startsWith('cityField')).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('rejects a cityField that repeats another declared field name, naming both paths', () => {
    // Feature: arcgis-cities, Property 8: The validator accepts cityField and timeoutMs only in their allowed forms
    // Validates: Requirements 1.4, 13.5
    fc.assert(
      fc.property(sourceSpec, (spec) => {
        const base = withoutOptional(spec) as unknown as SourceSpec;
        const candidates: [string, string][] = [[base.addressField, 'addressField']];
        if (base.exclude) candidates.push([base.exclude.field, 'exclude.field']);
        if (base.asOf.kind === 'row-field') candidates.push([base.asOf.field, 'asOf.field']);
        for (const d of declaredParts(base)) candidates.push([d.part.field, `${d.path}.field`]);
        for (const [name, firstPath] of candidates) {
          const result = outcome({ ...base, cityField: name });
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.message).toContain(name);
            expect(result.error.message).toContain(firstPath);
            expect(result.error.field.length).toBeGreaterThan(0);
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('accepts a timeoutMs only when it is a whole number from 1000 to 30000', () => {
    // Feature: arcgis-cities, Property 8: The validator accepts cityField and timeoutMs only in their allowed forms
    // Validates: Requirements 5.1, 5.2
    fc.assert(
      fc.property(sourceSpec, fc.integer({ min: 1000, max: 30000 }), (spec, ms) => {
        expect(outcome({ ...withoutOptional(spec), timeoutMs: ms }).ok).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
    fc.assert(
      fc.property(sourceSpec, badTimeouts, (spec, bad) => {
        const result = outcome({ ...withoutOptional(spec), timeoutMs: bad });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.field).toBe('timeoutMs');
      }),
      { numRuns: RUNS_HEAVY },
    );
    for (const edge of [1000, 30000]) {
      expect(outcome({ ...withoutOptional(fc.sample(sourceSpec, 1)[0]!), timeoutMs: edge }).ok).toBe(true);
    }
  });
});

describe('spec round trip', () => {
  it('parse, serialize and parse again gives an equal spec', () => {
    // Feature: arcgis-cities, Property 9: Spec round trip
    // Validates: Requirements 1.6, 5.5, 13.10
    fc.assert(
      fc.property(sourceSpec, (spec) => {
        const first = parseSpec(JSON.stringify(spec));
        const second = parseSpec(JSON.stringify(first));
        expect(second).toEqual(first);
        expect(first).toEqual(spec);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
