// Does not cover rejection rules, https or locality checks, or the shipped Detroit file.
// Those are in spec.test.ts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { declaredParts } from '../src/parts.js';
import { parseSpec, SpecError } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

describe('spec round trip', () => {
  it('parse, serialize and parse again gives a deeply equal spec', () => {
    // Feature: source-shapes, Property 16: Spec round trip
    // **Validates: Requirements 12.12**
    fc.assert(
      fc.property(sourceSpec, (generated) => {
        const first = parseSpec(JSON.stringify(generated));
        const second = parseSpec(JSON.stringify(first));
        expect(second).toEqual(first);
        expect(first).toEqual(generated);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const CLASS_NAMES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

// Every field-name slot of a spec in the validator's order, as a path and a setter.
function slots(spec: SourceSpec): { path: string; get: () => string; set: (name: string) => void }[] {
  const out: { path: string; get: () => string; set: (name: string) => void }[] = [
    { path: 'addressField', get: () => spec.addressField, set: (n) => { spec.addressField = n; } },
  ];
  const exclude = spec.exclude;
  if (exclude) out.push({ path: 'exclude.field', get: () => exclude.field, set: (n) => { exclude.field = n; } });
  const asOf = spec.asOf;
  if (asOf.kind === 'row-field') out.push({ path: 'asOf.field', get: () => asOf.field, set: (n) => { asOf.field = n; } });
  for (const d of declaredParts(spec)) {
    out.push({ path: `${d.path}.field`, get: () => d.part.field, set: (n) => { d.part.field = n; } });
  }
  return out;
}

describe('spec consistency', () => {
  it('an accepted spec has distinct field names and only valid class map values', () => {
    // Feature: source-shapes, Property 17: An accepted spec is internally consistent
    // **Validates: Requirements 1.8, 1.9, 1.11**
    fc.assert(
      fc.property(sourceSpec, (generated) => {
        const accepted = parseSpec(JSON.stringify(generated));
        const names = slots(accepted).map((s) => s.get());
        expect(new Set(names).size).toBe(names.length);
        for (const d of declaredParts(accepted)) {
          for (const value of Object.values(d.part.classMap)) expect(CLASS_NAMES).toContain(value);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a spec with one repeated field is rejected, naming the field and its first two uses', () => {
    // Feature: source-shapes, Property 17: An accepted spec is internally consistent
    // **Validates: Requirements 1.8, 1.11**
    fc.assert(
      fc.property(
        sourceSpec,
        fc.nat(),
        fc.nat(),
        (generated, a, b) => {
          const spec = JSON.parse(JSON.stringify(generated)) as SourceSpec;
          const list = slots(spec);
          fc.pre(list.length >= 2);
          const first = a % list.length;
          const second = first + 1 + (b % (list.length - first - 1 || 1));
          fc.pre(second < list.length);
          const name = list[first]!.get();
          list[second]!.set(name);
          let caught: unknown;
          try {
            parseSpec(JSON.stringify(spec));
          } catch (error) {
            caught = error;
          }
          expect(caught).toBeInstanceOf(SpecError);
          const error = caught as SpecError;
          expect(error.field).toBe(list[second]!.path);
          expect(error.message).toContain(name);
          expect(error.message).toContain(`first used at ${list[first]!.path}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
