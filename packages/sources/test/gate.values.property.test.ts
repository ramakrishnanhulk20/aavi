// Covers the value lines of scanValues for every registered spec: one line per distinct raw value, its class and its count.
// It does not cover the marks, the unused keys, bad replies, the printed text or the exit code of main.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { scanValues } from '../scripts/gate.js';
import { classifyRecord } from '../src/classify.js';
import { declaredParts } from '../src/parts.js';
import { specs } from '../src/specs.js';
import type { Class, ClassifiedRecord, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function classOfField(record: ClassifiedRecord, field: string): Class | undefined {
  if (record.wholeLine !== 'not-published' && record.wholeLine.field === field) return record.wholeLine.class;
  for (const side of [record.utilitySide, record.homeSide]) {
    if (side === 'not-published') continue;
    for (const part of side.parts) if (part.field === field) return part.class;
  }
  return undefined;
}

// A small pool per field so the same raw value repeats across groups: listed keys, near misses, blanks, numbers and noise.
function poolFor(classMap: Record<string, unknown>): fc.Arbitrary<unknown> {
  const keys = Object.keys(classMap);
  const nearMisses = keys.flatMap((k) => [k.toUpperCase(), k.toLowerCase(), ` ${k} `, `${k} x`]);
  const fixed: unknown[] = [null, '', '   ', '\t', 'Err:508', '#REF!', 0, 1, 7, ...keys, ...nearMisses];
  return fc.oneof(
    { weight: 8, arbitrary: fc.constantFrom(...fixed) },
    { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 8 }) },
    { weight: 1, arbitrary: fc.integer({ min: -5, max: 5 }).filter((n) => !Object.is(n, -0)) },
  );
}

const specAndGroups = fc.constantFrom(...specs.values()).chain((spec: SourceSpec) => {
  const parts = declaredParts(spec);
  const values = fc
    .tuple(...parts.map((d) => fc.option(poolFor(d.part.classMap as Record<string, unknown>), { nil: undefined, freq: 12 })))
    .map((vals) => {
      const row: Record<string, unknown> = {};
      parts.forEach((d, i) => {
        // An absent field is read as null by the gate.
        if (vals[i] !== undefined) row[d.part.field] = vals[i];
      });
      return row;
    });
  const list = fc.array(fc.record({ values, n: fc.integer({ min: 0, max: 1_000_000 }) }), { maxLength: 40 });
  return list.map((groups) => ({ spec, groups }));
});

describe('gate value lines', () => {
  // Feature: city-gate, Property 1: Every seen value appears exactly once with its true class and count
  /**
   * **Validates: Requirements 4.1, 4.2, 4.3, 15.2**
   */
  it('gives one line per distinct raw value with the classifier class and the summed count', () => {
    fc.assert(
      fc.property(specAndGroups, ({ spec, groups }) => {
        const scan = scanValues(groups, spec);
        if (typeof scan === 'string') throw new Error(`expected a scan, got ${scan}`);

        for (const declared of declaredParts(spec)) {
          const field = declared.part.field;
          const expected = new Map<string, { raw: unknown; count: number }>();
          for (const group of groups) {
            const raw = Object.hasOwn(group.values, field) ? group.values[field] : null;
            const id = JSON.stringify(raw);
            const held = expected.get(id);
            if (held === undefined) expected.set(id, { raw, count: group.n });
            else held.count += group.n;
          }

          const lines = scan.values.filter((line) => line.field === field);
          expect(lines).toHaveLength(expected.size);
          expect(new Set(lines.map((line) => JSON.stringify(line.raw))).size).toBe(lines.length);
          for (const line of lines) {
            const want = expected.get(JSON.stringify(line.raw));
            expect(want).toBeDefined();
            expect(line.count).toBe(want?.count);
            const alone = classifyRecord({ [field]: want?.raw }, spec);
            expect(line.class).toBe(classOfField(alone, field));
          }
        }
        // No line for a field the spec does not declare.
        const declaredFields = new Set(declaredParts(spec).map((d) => d.part.field));
        for (const line of scan.values) expect(declaredFields.has(line.field)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
