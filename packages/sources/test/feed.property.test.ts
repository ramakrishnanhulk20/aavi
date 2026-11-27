// Covers the outFields of the candidate query and the request of the two grouped queries.
// It does not cover reply reading, the count and layer queries, or the census and crosscheck totals.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { queryCandidates, queryGroupedCounts, queryPartGroups } from '../src/feed.js';
import { declaredParts } from '../src/parts.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function expectedFields(spec: SourceSpec): string[] {
  const names = [spec.addressField, ...declaredParts(spec).map((d) => d.part.field)];
  if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
  if (spec.cityField !== undefined) names.push(spec.cityField);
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
        expect([...sentNames].sort()).toEqual([...new Set([...expected, 'OBJECTID'])].sort());
        expect(sent).not.toContain(' ');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: arcgis-cities, Property 3: The town field is requested after the 0.3.0 fields
  /** **Validates: Requirements 2.3, 4.5** */
  it('Property 3: the town field comes after the 0.3.0 fields, each name once', async () => {
    const withTown = sourceSpec.filter((s) => s.cityField !== undefined);
    await fc.assert(
      fc.asyncProperty(withTown, fc.boolean(), async (generated, reuse) => {
        const old = expectedFields({ ...generated, cityField: undefined });
        // A town field that is already requested must not appear twice.
        const cityField = reuse ? (old[old.length - 1] as string) : (generated.cityField as string);
        const spec: SourceSpec = { ...generated, cityField };
        const fake = createFakeFetch(() => ({ json: { features: [] } }));
        await queryCandidates(spec, '1=1', { fetch: fake.fetch });

        const sent = new URL(fake.urls[0] as string).searchParams.get('outFields') as string;
        const expected = [...new Set([...old, cityField, 'OBJECTID'])];
        expect(sent.split(',')).toEqual(expected);
        if (!reuse) expect(sent.split(',').slice(0, old.length)).toEqual([...new Set(old)]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: arcgis-cities, Property 7: Census and crosscheck ignore the town field
  /** **Validates: Requirements 4.3, 4.4** */
  it('Property 7: the grouped queries are the same with and without the town field', async () => {
    const withTown = sourceSpec.filter((s) => s.cityField !== undefined);
    await fc.assert(
      fc.asyncProperty(withTown, async (spec) => {
        const bare: SourceSpec = { ...spec };
        delete (bare as { cityField?: string }).cityField;
        const city = spec.cityField as string;

        const sentFor = async (s: SourceSpec): Promise<string[]> => {
          const fake = createFakeFetch(() => ({ json: { features: [] } }));
          if (s.wholeLine !== undefined) await queryGroupedCounts(s, { fetch: fake.fetch });
          await queryPartGroups(s, { fetch: fake.fetch });
          return fake.urls;
        };
        const urlsWith = await sentFor(spec);
        const urlsWithout = await sentFor(bare);

        expect(urlsWith).toEqual(urlsWithout);
        for (const url of urlsWith) {
          const params = new URL(url).searchParams;
          expect(params.get('where')).toBe('1=1');
          expect((params.get('groupByFieldsForStatistics') as string).split(',')).not.toContain(city);
          expect(params.get('outFields')).toBeNull();
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
