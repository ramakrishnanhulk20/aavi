// Covers one case: the census job still returns its counts when the live field list no
// longer matches the Spec. Flagging the mismatch is the Crew App's job. It does not cover
// the census arithmetic (see census.test.ts) or the lookup path's source-changed result.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { census } from '../src/census.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const censusReply = JSON.parse(
  readFileSync(new URL('./fixtures/feed-census.json', import.meta.url), 'utf8'),
) as unknown;

describe('census with a changed field list', () => {
  it('still returns the counts and asks for no field list', async () => {
    const fake = createFakeFetch((url) => {
      if (url.searchParams.has('outStatistics')) return { json: censusReply };
      return { json: { fields: [{ name: 'renamed_field', type: 'esriFieldTypeString' }] } };
    });

    const result = await census(detroitSpec, { fetch: fake.fetch });

    expect(result.total).toBe(253950);
    expect(fake.urls.every((u) => new URL(u).searchParams.has('outStatistics'))).toBe(true);
  });
});
