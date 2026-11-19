// Covers the outFields of the candidate query only. It does not cover the other query parameters,
// the reply reading, or the grouped, count and layer queries.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { queryCandidates } from '../src/feed.js';
import { declaredParts } from '../src/parts.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function expectedFields(spec: SourceSpec): string[] {
  const names = [spec.addressField, ...declaredParts(spec).map((d) => d.part.field)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  return names;
}

describe('feed properties', () => {
  // Feature: source-shapes, Property 13: Candidate fields are exactly the declared fields
  /** **Validates: Requirements 5.8, 5.9** */
  it('Property 13: the candidate query asks for exactly the declared fields, each once', async () => {
    await fc.assert(
      fc.asyncProperty(sourceSpec, async (spec) => {
        const fake = createFakeFetch(() => ({ json: { features: [] } }));
        await queryCandidates(spec, '1=1', { fetch: fake.fetch });

        expect(fake.urls).toHaveLength(1);
        const sent = new URL(fake.urls[0] as string).searchParams.get('outFields') as string;
        const sentNames = sent.split(',');
        const expected = expectedFields(spec);

        expect(new Set(sentNames).size).toBe(sentNames.length);
        expect([...sentNames].sort()).toEqual([...new Set(expected)].sort());
        expect(sent).not.toContain(' ');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
