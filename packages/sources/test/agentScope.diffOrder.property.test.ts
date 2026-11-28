// This file does not cover which lines appear, the toward-non-lead flag, or how
// main prints them. It tests only the order of the lines diffClassMaps returns.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { diffClassMaps } from '../scripts/agent-scope.js';
import { SEVERITY_ORDER } from '../src/classify.js';
import { declaredParts } from '../src/parts.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Entries = Array<[string, string]>;

// Seven declared parts: wholeLine, utility official and two raise-only,
// home official and two raise-only.
const PART_COUNT = 7;

// Keys include non-ASCII and astral characters, where code-point order and
// UTF-16 order differ.
const rawKey = fc.oneof(
  fc.string({ maxLength: 4 }),
  fc.array(fc.constantFrom('a', 'B', '1', ' ', '\u00e9', '\uff5e', '\ud83d\ude00', '\ue000'), { maxLength: 4 }).map((cs) => cs.join('')),
);

const entries: fc.Arbitrary<Entries> = fc.uniqueArray(fc.tuple(rawKey, fc.constantFrom(...SEVERITY_ORDER)), {
  selector: ([k]) => k,
  maxLength: 6,
});

const partEntries = fc.array(entries, { minLength: PART_COUNT, maxLength: PART_COUNT });

function build(parts: Entries[]): SourceSpec {
  const part = (e: Entries) => ({ field: 'f', classMap: Object.fromEntries(e) });
  return {
    wholeLine: part(parts[0]!),
    utilitySide: { official: part(parts[1]!), raiseOnly: [part(parts[2]!), part(parts[3]!)] },
    homeSide: { official: part(parts[4]!), raiseOnly: [part(parts[5]!), part(parts[6]!)] },
  } as unknown as SourceSpec;
}

function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

// A permutation of each part's entries, so the maps hold the same content in a
// different insertion order.
function shuffled(parts: Entries[], seeds: number[]): Entries[] {
  return parts.map((e, i) => {
    const seed = seeds[i] ?? 0;
    return e
      .map((pair, j) => ({ pair, sortKey: ((j + 1) * 2654435761 + seed * 40503) % 1000003 }))
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((x) => x.pair);
  });
}

describe('Property 25: diff lines are always printed in a fixed order', () => {
  /**
   * **Validates: Requirements 15.9**
   */
  it('orders lines by declared part, then by raw key in code-point order', () => {
    fc.assert(
      fc.property(partEntries, partEntries, (oldParts, newParts) => {
        const newSpec = build(newParts);
        const order = declaredParts(newSpec).map((d) => d.path);
        expect(order).toHaveLength(PART_COUNT);

        const lines = diffClassMaps(build(oldParts), newSpec);
        for (let i = 1; i < lines.length; i++) {
          const prev = lines[i - 1]!;
          const cur = lines[i]!;
          const a = order.indexOf(prev.partPath);
          const b = order.indexOf(cur.partPath);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(b).toBeGreaterThanOrEqual(0);
          if (a === b) {
            expect(compareCodePoints(prev.rawKey, cur.rawKey)).toBeLessThan(0);
          } else {
            expect(a).toBeLessThan(b);
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 15.9**
   */
  it('gives the same lines however the input maps were built up', () => {
    fc.assert(
      fc.property(
        partEntries,
        partEntries,
        fc.array(fc.nat(), { minLength: PART_COUNT, maxLength: PART_COUNT }),
        fc.array(fc.nat(), { minLength: PART_COUNT, maxLength: PART_COUNT }),
        (oldParts, newParts, seedsOld, seedsNew) => {
          const plain = diffClassMaps(build(oldParts), build(newParts));
          const reordered = diffClassMaps(build(shuffled(oldParts, seedsOld)), build(shuffled(newParts, seedsNew)));
          const reversed = diffClassMaps(
            build(oldParts.map((e) => [...e].reverse())),
            build(newParts.map((e) => [...e].reverse())),
          );
          expect(reordered).toEqual(plain);
          expect(reversed).toEqual(plain);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('puts an astral character after a character above the basic plane gap', () => {
    const spec = (e: Entries) => build([e, [], [], [], [], [], []]);
    const lines = diffClassMaps('none', spec([['\ud83d\ude00', 'unknown'], ['\uff5e', 'unknown']]));
    expect(lines.map((l) => l.rawKey)).toEqual(['\uff5e', '\ud83d\ude00']);
  });
});
