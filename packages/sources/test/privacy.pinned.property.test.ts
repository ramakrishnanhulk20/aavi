// Does not cover reading real spec files, files outside the Known_Nine, or the scan of file contents.
// It checks only the pure comparison of a testBuilding against the pinned value.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { KNOWN_NINE_KEYS, PINNED_NINE, pinnedMismatches, type TestBuilding } from './helpers/privacyScan.js';

const FIELDS = ['number', 'typedStreet', 'word', 'tail'] as const;

const cityKey = fc.constantFrom(...KNOWN_NINE_KEYS);
const field = fc.constantFrom(...FIELDS);
// Placeholder text with a marker no message word contains, so "never copies the value" is checkable.
const placeholder = fc.stringMatching(/^[A-Za-z]{0,8}$/).map((s) => `Q9X${s}`);

function allPinned(): Array<[string, TestBuilding]> {
  return KNOWN_NINE_KEYS.map((key) => [key, { ...(PINNED_NINE[key] as TestBuilding) }]);
}

describe('Property 16: a changed pinned building always fails the privacy scan, naming the city', () => {
  it('reports no line when every spec carries its pinned value', () => {
    expect(pinnedMismatches(allPinned())).toEqual([]);
  });

  it('**Validates: Requirements 9.2** names the city and the field when one field differs', () => {
    fc.assert(
      fc.property(cityKey, field, placeholder, (key, changed, text) => {
        const pinned = PINNED_NINE[key] as TestBuilding;
        fc.pre(text !== pinned[changed]);
        const buildings = allPinned().map(([k, b]): [string, TestBuilding] =>
          k === key ? [k, { ...b, [changed]: text }] : [k, b],
        );
        const lines = pinnedMismatches(buildings);
        expect(lines).toHaveLength(1);
        expect(lines[0]?.startsWith(`${key}:`)).toBe(true);
        expect(lines[0]).toContain(changed);
        expect(lines[0]).not.toContain(text);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('**Validates: Requirements 9.2** names the city when its spec is missing', () => {
    fc.assert(
      fc.property(cityKey, (key) => {
        const lines = pinnedMismatches(allPinned().filter(([k]) => k !== key));
        expect(lines).toHaveLength(1);
        expect(lines[0]?.startsWith(`${key}:`)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
