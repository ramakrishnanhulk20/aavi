// Covers the outFields of the candidate query only. It does not cover the other query parameters,
// the reply reading, or the grouped, count and sample queries.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { queryCandidates } from '../src/feed.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { fieldName, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Names drawn from a tiny pool so the address field, the whole-line field and the sides often collide.
const sharedName = fc.constantFrom('A', 'B', 'C', 'D');
const anyName = fc.oneof({ weight: 3, arbitrary: sharedName }, { weight: 1, arbitrary: fieldName });

const specWithSharedNames: fc.Arbitrary<SourceSpec> = fc
  .tuple(sourceSpec, anyName, anyName, anyName, anyName)
  .map(([spec, address, whole, utility, home]) => ({
    ...spec,
    addressField: address,
    wholeLine: { ...spec.wholeLine, field: whole },
    ...(spec.utilitySide ? { utilitySide: { ...spec.utilitySide, field: utility } } : {}),
    ...(spec.homeSide ? { homeSide: { ...spec.homeSide, field: home } } : {}),
  }));

function expectedOutFields(spec: SourceSpec): string {
  const names = [spec.addressField, spec.wholeLine.field];
  if (spec.utilitySide) names.push(spec.utilitySide.field);
  if (spec.homeSide) names.push(spec.homeSide.field);
  const seen: string[] = [];
  for (const n of names) if (!seen.includes(n)) seen.push(n);
  return seen.join(',');
}

describe('feed properties', () => {
  /** **Validates: Requirements 8.1, 8.2, 8.3** */
  it('Property 14: the candidate query asks for exactly the classifier fields', async () => {
    await fc.assert(
      fc.asyncProperty(specWithSharedNames, async (spec) => {
        const fake = createFakeFetch(() => ({ json: { features: [] } }));
        await queryCandidates(spec, '1=1', { fetch: fake.fetch });

        expect(fake.urls).toHaveLength(1);
        const sent = new URL(fake.urls[0] as string).searchParams.get('outFields');
        expect(sent).toBe(expectedOutFields(spec));
        expect(sent).not.toContain(' ');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
