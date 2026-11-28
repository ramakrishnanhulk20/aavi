// Not covered here: line order, the 200 character cut, other parts than wholeLine,
// and the property over random maps (see agentScope.towardNonLead.property.test.ts).
import { describe, expect, it } from 'vitest';
import { diffClassMaps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

function specWith(classMap: Record<string, string>): SourceSpec {
  return { wholeLine: { classMap } } as unknown as SourceSpec;
}

describe('a removed class-map key reads unknown', () => {
  it('marks a removed lead key', () => {
    const lines = diffClassMaps(specWith({ a: 'lead' }), specWith({}));
    expect(lines).toEqual([
      { partPath: 'wholeLine', rawKey: 'a', oldClass: 'lead', newClass: 'unknown (removed)', towardNonLead: true },
    ]);
  });

  it('marks a removed galvanized-requiring-replacement key', () => {
    const lines = diffClassMaps(specWith({ a: 'galvanized-requiring-replacement' }), specWith({}));
    expect(lines.map((l) => [l.newClass, l.towardNonLead])).toEqual([['unknown (removed)', true]]);
  });

  it('does not mark a removed non-lead key, since unknown is more severe', () => {
    const lines = diffClassMaps(specWith({ a: 'non-lead' }), specWith({}));
    expect(lines.map((l) => [l.newClass, l.towardNonLead])).toEqual([['unknown (removed)', false]]);
  });

  it('marks a key changed from lead to unknown', () => {
    const lines = diffClassMaps(specWith({ a: 'lead' }), specWith({ a: 'unknown' }));
    expect(lines.map((l) => [l.oldClass, l.newClass, l.towardNonLead])).toEqual([['lead', 'unknown', true]]);
  });
});
