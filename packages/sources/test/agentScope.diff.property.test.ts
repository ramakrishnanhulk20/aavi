// This file does not cover the order of the printed lines, the toward-non-lead
// flag, malformed class maps, or how main prints the lines. It tests only which
// (part path, raw key) pairs diffClassMaps reports as changed.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { diffClassMaps } from '../scripts/agent-scope.js';
import type { Part, SourceSpec } from '../src/types.js';
import { classValue, partMap, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Parts of a spec by path, written out here and not taken from src/parts.ts.
function partsByPath(spec: SourceSpec): Map<string, Part> {
  const out = new Map<string, Part>();
  if (spec.wholeLine) out.set('wholeLine', spec.wholeLine);
  for (const slot of ['utilitySide', 'homeSide'] as const) {
    const side = spec[slot];
    if (!side) continue;
    if (side.official) out.set(`${slot}.official`, side.official);
    (side.raiseOnly ?? []).forEach((p, i) => out.set(`${slot}.raiseOnly[${i}]`, p));
  }
  return out;
}

// A straightforward diff over the union of paths and the union of keys.
// A key missing from the old map counts as 'none'. A key missing from the new map reads unknown (C1).
function referenceDiff(oldSpec: SourceSpec | 'none', newSpec: SourceSpec): Map<string, [string, string]> {
  const before = oldSpec === 'none' ? new Map<string, Part>() : partsByPath(oldSpec);
  const after = partsByPath(newSpec);
  const result = new Map<string, [string, string]>();
  const paths = new Set([...before.keys(), ...after.keys()]);
  for (const path of paths) {
    const a: Record<string, string> = before.get(path)?.classMap ?? {};
    const b: Record<string, string> = after.get(path)?.classMap ?? {};
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const x = Object.hasOwn(a, key) ? a[key]! : 'none';
      const y = Object.hasOwn(b, key) ? b[key]! : 'unknown (removed)';
      if (x !== y) result.set(JSON.stringify([path, key]), [x, y]);
    }
  }
  return result;
}

// A second spec made from the first by keeping, changing or dropping each key
// of each part's class map and adding new keys, so the two maps share keys.
const editedPair = fc
  .tuple(sourceSpec, fc.gen())
  .map(([oldSpec, gen]): [SourceSpec, SourceSpec] => {
    const newSpec = structuredClone(oldSpec);
    for (const part of partsByPath(newSpec).values()) {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(part.classMap)) {
        const choice = gen(fc.constantFrom<('keep' | 'change' | 'drop')[]>, 'keep', 'change', 'drop');
        if (choice === 'keep') next[key] = value;
        else if (choice === 'change') next[key] = gen(() => classValue);
      }
      if (gen(fc.boolean)) Object.assign(next, gen(() => partMap({ maxKeys: 3 })));
      part.classMap = next as Part['classMap'];
    }
    return [oldSpec, newSpec];
  });

const independentPair = fc.tuple(sourceSpec, sourceSpec);

const pairs = fc.oneof(
  { weight: 3, arbitrary: editedPair },
  { weight: 1, arbitrary: independentPair },
  { weight: 1, arbitrary: sourceSpec.map((s): [SourceSpec, SourceSpec] => [structuredClone(s), s]) },
);

function printedPairs(lines: ReturnType<typeof diffClassMaps>): Map<string, [string, string]> {
  const out = new Map<string, [string, string]>();
  for (const l of lines) out.set(JSON.stringify([l.partPath, l.rawKey]), [l.oldClass, l.newClass]);
  return out;
}

describe('Property 23: the class change diff equals a reference diff over the union of keys', () => {
  /**
   * **Validates: Requirements 15.4, 15.5, 15.6, 15.12**
   */
  it('prints exactly the pairs whose class differs, with both classes, between two specs', () => {
    fc.assert(
      fc.property(pairs, ([oldSpec, newSpec]) => {
        const lines = diffClassMaps(oldSpec, newSpec);
        const printed = printedPairs(lines);
        expect(printed.size).toBe(lines.length);
        expect(printed).toEqual(referenceDiff(oldSpec, newSpec));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 15.4, 15.5, 15.6, 15.12**
   */
  it('prints every key of every part, from none, for a city new to main', () => {
    fc.assert(
      fc.property(sourceSpec, (newSpec) => {
        const lines = diffClassMaps('none', newSpec);
        expect(printedPairs(lines)).toEqual(referenceDiff('none', newSpec));
        for (const l of lines) expect(l.oldClass).toBe('none');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
