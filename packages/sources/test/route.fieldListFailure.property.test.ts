// Does not cover: a field list that reads fine but differs from the Spec (route.sourceChanged.property.test.ts),
// the 15-minute cache itself, or the combiner.
// Feature: m8-fixes, Property 5: A failed field-list read never answers and never carries a class
// Validates: Requirements 1.8
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lookupAtMatch } from '../src/route.js';
import { checkSample } from '../src/sample.js';
import { specFor } from '../src/specs.js';
import type { Deps, GeocoderMatch, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const philadelphia = specFor('philadelphia') as SourceSpec;

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/philadelphia/${name}`, import.meta.url)), 'utf8'));
}

const match: GeocoderMatch = {
  matchedAddress: '1400 JOHN F KENNEDY BLVD, PHILADELPHIA, PA, 19107',
  addressComponents: { zip: '19107', streetName: 'JOHN F KENNEDY', preType: '', city: 'PHILADELPHIA', preDirection: '', preQualifier: '' },
  geo: { stateFips: '42', countyGeoid: '42101', placeGeoid: '4260000' },
  point: { lon: -75.16341, lat: 39.95331 },
};

// Each world gets its own clock, 20 minutes after the last, so the field-list cache never carries over.
let tick = Date.UTC(2031, 0, 1);
function clock(): () => Date {
  tick += 20 * 60_000;
  const at = tick;
  return () => new Date(at);
}

type Failure = 'http-500' | 'transport-throws' | 'not-json' | 'no-fields-list';
const failure: fc.Arbitrary<Failure> = fc.constantFrom('http-500', 'transport-throws', 'not-json', 'no-fields-list');

// Everything that is not the layer description counts as a data call. A good source answers those, so a
// code path that skips the field check would go on and read data.
function world(kind: Failure) {
  const dataCalls: string[] = [];
  const features: { attributes: Record<string, unknown> }[] = fixture('feed-candidates.json').features;
  let rowCalls = 0;
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const isData = url.pathname.endsWith('/query');
    if (isData) {
      dataCalls.push(url.search);
      if (url.searchParams.get('returnCountOnly') === 'true') return new Response(JSON.stringify(fixture('feed-count.json')), { status: 200 });
      if (url.searchParams.has('resultOffset')) {
        const at = rowCalls;
        rowCalls += 1;
        return new Response(JSON.stringify({ features: [{ attributes: features[at]?.attributes }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ features: [] }), { status: 200 });
    }
    switch (kind) {
      case 'http-500':
        return new Response('{}', { status: 500 });
      case 'transport-throws':
        throw new TypeError('network down');
      case 'not-json':
        return new Response('<html>nope</html>', { status: 200 });
      case 'no-fields-list':
        return new Response(JSON.stringify({ name: 'layer' }), { status: 200 });
    }
  }) as typeof fetch;
  const deps: Deps = { fetch: fetchStub, now: clock(), randomInt: (max) => max - 1 };
  return { deps, dataCalls };
}

describe('Property 5: a failed field-list read never answers and never carries a class', () => {
  it('lookupAtMatch gives source-unavailable and reads no data', async () => {
    await fc.assert(
      fc.asyncProperty(failure, async (kind) => {
        const w = world(kind);
        const out = await lookupAtMatch(philadelphia, match, w.deps);
        expect(out).toEqual({ state: 'source-unavailable' });
        expect('class' in out || 'base' in out).toBe(false);
        expect(w.dataCalls).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('checkSample gives source-unavailable and reads no data', async () => {
    await fc.assert(
      fc.asyncProperty(failure, async (kind) => {
        const w = world(kind);
        const out = await checkSample(philadelphia, w.deps);
        expect(out).toEqual({ state: 'source-unavailable' });
        expect(w.dataCalls).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
