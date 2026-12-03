// Does not cover what the matcher returns, the class of an answer, or the dates a layer read gives.
// It counts scripted calls by kind only. Every address is built from parts at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { matchAddress } from '../src/lookup.js';
import { createFakeFetch, type FakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLineAt } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
if (!spec.wholeLine) throw new Error('the Detroit spec must declare a whole-line class');
const WHOLE_FIELD = spec.wholeLine.field;
const SIDE_FIELDS: readonly string[] = [spec.utilitySide, spec.homeSide].flatMap((side) => [
  ...(side?.official ? [side.official.field] : []),
  ...(side?.raiseOnly ?? []).map((p) => p.field),
]);

type TypedMode = 'one' | 'none' | 'two' | 'fault';
type RowMode = 'one' | 'none' | 'fault';
type FeedMode = { rows: number } | 'fault';
type Kind = 'geocoder' | 'candidate-query' | 'layer-date' | 'other';

interface Scenario {
  visitor: GeneratedMatch;
  typed: string;
  typedMode: TypedMode;
  rowMode: RowMode;
  feed: FeedMode;
}

const scenario: fc.Arbitrary<Scenario> = fc.record({
  visitor: geocoderMatch,
  typed: fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`),
  typedMode: fc.constantFrom<TypedMode>('one', 'one', 'none', 'two', 'fault'),
  rowMode: fc.constantFrom<RowMode>('one', 'one', 'none', 'fault'),
  feed: fc.oneof(
    { weight: 4, arbitrary: fc.integer({ min: 0, max: 4 }).map((rows) => ({ rows })) },
    { weight: 1, arbitrary: fc.constant<FeedMode>('fault') },
  ),
  sameLine: fc.boolean(),
  })
  .map(({ sameLine: same, ...s }): Scenario => (same ? { ...s, typed: s.visitor.matchedAddress } : s));

function kindOf(raw: string): Kind {
  const url = new URL(raw);
  if (url.host === GEOCODER_HOST) return 'geocoder';
  if (url.host === FEED_HOST) return url.searchParams.has('where') ? 'candidate-query' : 'layer-date';
  return 'other';
}

function replyFor(mode: TypedMode | RowMode, visitor: GeneratedMatch): Scripted {
  switch (mode) {
    case 'one': return { json: { result: { addressMatches: [visitor] } } };
    case 'two': return { json: { result: { addressMatches: [visitor, visitor] } } };
    case 'none': return { json: { result: { addressMatches: [] } } };
    default: return { fault: 'server-error' };
  }
}

function transport(s: Scenario): FakeFetch {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      return replyFor(asked === s.typed ? s.typedMode : s.rowMode, s.visitor);
    }
    if (url.host === FEED_HOST) {
      if (!url.searchParams.has('where')) return { json: { editingInfo: { dataLastEditDate: 1_700_000_000_000 } } };
      if (s.feed === 'fault') return { fault: 'server-error' };
      const features = Array.from({ length: s.feed.rows }, (_, i) => {
        const attributes: Record<string, unknown> = {
          OBJECTID: i + 1,
          [spec.addressField]: rowLineAt(s.visitor.matchedAddress, i),
          [WHOLE_FIELD]: 'Lead Status Unknown',
        };
        for (const field of SIDE_FIELDS) attributes[field] = null;
        return { attributes };
      });
      return { json: { features } };
    }
    return undefined;
  });
}

function count(urls: readonly string[], kind: Kind): number {
  return urls.filter((u) => kindOf(u) === kind).length;
}

function ofKinds(urls: readonly string[], kinds: readonly Kind[]): string[] {
  return urls.filter((u) => kinds.includes(kindOf(u))).sort();
}

describe('calls the matcher makes', () => {
  it('Property 2: no layer date read, and lookup adds no Geocoder, Feed or confirmation call', async () => {
    // Feature: address-match, Property 2: The Matcher never calls the layer date read, and never calls the Geocoder, the Feed or confirmation outside itself
    // **Validates: Requirements 1.6, 1.9**
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const viaMatch = transport(s);
        await matchAddress(spec, s.typed, { fetch: viaMatch.fetch });
        const viaLookup = transport(s);
        await lookup(spec, s.typed, { fetch: viaLookup.fetch });

        expect(count(viaMatch.urls, 'layer-date')).toBe(0);
        expect(count(viaMatch.urls, 'other')).toBe(0);
        expect(count(viaLookup.urls, 'layer-date')).toBeLessThanOrEqual(1);
        expect(count(viaLookup.urls, 'other')).toBe(0);

        const owned: readonly Kind[] = ['geocoder', 'candidate-query'];
        expect(ofKinds(viaLookup.urls, owned)).toEqual(ofKinds(viaMatch.urls, owned));
        expect(count(viaLookup.urls, 'geocoder')).toBe(count(viaMatch.urls, 'geocoder'));
        expect(count(viaLookup.urls, 'candidate-query')).toBe(count(viaMatch.urls, 'candidate-query'));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a matched address with the layer date read in lookup shows the read is lookup-only', async () => {
    const visitor = fc.sample(geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress)), 1)[0]!;
    const s: Scenario = { visitor, typed: visitor.matchedAddress, typedMode: 'one', rowMode: 'one', feed: { rows: 1 } };
    const viaMatch = transport(s);
    const matched = await matchAddress(spec, s.typed, { fetch: viaMatch.fetch });
    const viaLookup = transport(s);
    await lookup(spec, s.typed, { fetch: viaLookup.fetch });
    expect(matched.state).toBe('matched');
    expect(count(viaMatch.urls, 'layer-date')).toBe(0);
    if (spec.asOf.kind === 'layer-edit') expect(count(viaLookup.urls, 'layer-date')).toBe(1);
  });
});
