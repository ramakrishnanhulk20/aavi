// Not covered here: line order, printing and the 200 character cut, other parts than wholeLine,
// and class values outside SEVERITY_ORDER.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { diffClassMaps } from '../scripts/agent-scope.js';
import { SEVERITY_ORDER } from '../src/classify.js';
import type { SourceSpec } from '../src/types.js';

type ClassMap = Record<string, string>;

function specWith(classMap: ClassMap): SourceSpec {
  return { wholeLine: { classMap } } as unknown as SourceSpec;
}

const classArb = fc.constantFrom(...SEVERITY_ORDER);
const keyArb = fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');
const mapArb = fc.dictionary(keyArb, classArb);

describe('agent scope toward-non-lead marking', () => {
  // Property 24: Toward-non-lead marking is exactly the severity-decreasing changes, a removed key read as unknown, and the keys added as non-lead
  // **Validates: Requirements 15.7, 15.13**
  it('marks exactly the less severe changes and the keys added as non-lead', () => {
    fc.assert(
      fc.property(mapArb, mapArb, (oldMap, newMap) => {
        const lines = diffClassMaps(specWith(oldMap), specWith(newMap));

        const expectedMarked = new Set<string>();
        for (const key of new Set([...Object.keys(oldMap), ...Object.keys(newMap)])) {
          const before = oldMap[key];
          const after = newMap[key];
          if (before === undefined) {
            if (after === 'non-lead') expectedMarked.add(key);
          } else if (SEVERITY_ORDER.indexOf((after ?? 'unknown') as never) > SEVERITY_ORDER.indexOf(before as never)) {
            expectedMarked.add(key);
          }
        }

        const marked = new Set(lines.filter((l) => l.towardNonLead).map((l) => l.rawKey));
        expect(marked).toEqual(expectedMarked);
        expect(lines.filter((l) => l.towardNonLead).length).toBe(expectedMarked.size);
      }),
    );
  });

  it('marks a new non-lead key and leaves a new lead key unmarked', () => {
    const lines = diffClassMaps('none', specWith({ a: 'non-lead', b: 'lead' }));
    expect(lines.map((l) => [l.rawKey, l.towardNonLead])).toEqual([
      ['a', true],
      ['b', false],
    ]);
  });
});
