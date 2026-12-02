// Does not cover the Census reply parser, the time budget for every source, or the order of the combiner rules (see the route property tests).
// The recorded fixtures have no geography layers yet, so this file adds the States, Counties and Incorporated Places layers to a
// recorded Census reply in memory. The building is Buffalo City Hall. The city source is the recorded state source moved to another host.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { candidatesFor, combine, lookupAddress } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { Answer, GeoCodes, LookupResult, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { freshClock, liveSpec, withFieldList } from './helpers/fieldListStub.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const nysGeocode = fixture('nys/geocode.json');
const nysRowGeocode = fixture('nys/geocode-candidate-1.json');
const nysFeed: Record<string, unknown>[] = fixture('nys/feed-candidates.json');
const nysLayer = fixture('nys/layer.json');
const typed: string = nysGeocode.result.input.address.address;

const BUFFALO: GeoCodes = { stateFips: '36', countyGeoid: '36029', placeGeoid: '3611000' };
const ALBANY_PLACE = '3601000';

const nys = liveSpec(specFor('nys') as SourceSpec);
const STATE_HOST = new URL(nys.endpoint).host;
const CITY_HOST = 'city-utility.test';
const city: SourceSpec = {
  ...nys,
  key: 'buffalo-test',
  order: 9999,
  name: 'City water test source',
  endpoint: nys.endpoint.replace(STATE_HOST, CITY_HOST),
  locality: { state: 'NY', stateFips: '36', placeGeoids: [BUFFALO.placeGeoid as string] },
  asOf: { kind: 'none' },
};

// The recorded reply with the layers Census sends for the geographies call, added here.
function withGeographies(geo: GeoCodes) {
  const reply = structuredClone(nysGeocode);
  const match = reply.result.addressMatches[0];
  const layers: Record<string, unknown[]> = {
    States: [{ STATE: geo.stateFips }],
    Counties: [{ GEOID: geo.countyGeoid }],
  };
  if (geo.placeGeoid !== null) layers['Incorporated Places'] = [{ GEOID: geo.placeGeoid }];
  match.geographies = layers;
  return reply;
}

interface Setup {
  geo?: GeoCodes;
  stateRows?: Record<string, unknown>[];
  stateReply?: Partial<Scripted>;
  cityReply?: Partial<Scripted>;
}

function transport(opts: Setup = {}) {
  const census = withGeographies(opts.geo ?? BUFFALO);
  return createFakeFetch(withFieldList(nys, withFieldList(city, (url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      return { json: url.searchParams.get('address') === typed ? census : nysRowGeocode };
    }
    if (url.host === STATE_HOST) {
      if (!url.pathname.startsWith('/resource/')) return { json: nysLayer };
      return { json: opts.stateRows ?? nysFeed, ...opts.stateReply };
    }
    if (url.host === CITY_HOST) return { json: nysFeed, ...opts.cityReply };
    return undefined;
  })));
}

const CITY_ANSWER = (): Answer => ({
  state: 'answer',
  matchedAddress: '65 NIAGARA SQ, BUFFALO, NY, 14202',
  class: 'unknown',
  base: 'unknown',
  wholeLine: 'not-published',
  utilitySide: 'not-published',
  homeSide: 'not-published',
  recordCount: 1,
  sourceName: 'x',
  sourceUrl: 'https://example.test/',
  asOf: 'date not published',
});

describe('candidatesFor with a Buffalo point', () => {
  const albanyCity: SourceSpec = { ...city, key: 'albany-test', locality: { ...city.locality, placeGeoids: [ALBANY_PLACE] } };
  const otherState: SourceSpec = { ...nys, key: 'other-state-test', locality: { state: 'PA', stateFips: '42' } };

  it('keeps the state source and the city source for that place, and drops others', () => {
    const keys = candidatesFor(BUFFALO, [nys, city, albanyCity, otherState]).map((s) => s.key);
    expect(keys).toEqual(['nys', 'buffalo-test']);
  });

  it('gives no candidates without a geography', () => {
    expect(candidatesFor(null, [nys, city])).toEqual([]);
  });
});

describe('combine', () => {
  it('gives could-not-confirm-utility naming both utilities when two sources answer', () => {
    const result = combine([CITY_ANSWER(), CITY_ANSWER()], [nys, city]);
    expect(result).toEqual({
      state: 'could-not-confirm-utility',
      utilities: [
        { name: nys.name, publisherPage: nys.publisherPage },
        { name: city.name, publisherPage: city.publisherPage },
      ],
    });
  });

  it('gives source-unavailable when one source is source-changed and the other could not confirm a unique match', () => {
    const changed: LookupResult = { state: 'source-changed' };
    const unconfirmed: LookupResult = { state: 'could-not-confirm-unique-match' };
    expect(combine([changed, unconfirmed], [nys, city])).toEqual({ state: 'source-unavailable' });
    expect(combine([unconfirmed, changed], [nys, city])).toEqual({ state: 'source-unavailable' });
  });
  it('gives source-unavailable when one source is unavailable and the other answers', () => {
    const results: LookupResult[] = [{ state: 'source-unavailable' }, CITY_ANSWER()];
    expect(combine(results, [nys, city])).toEqual({ state: 'source-unavailable' });
  });
});

describe('lookupAddress across state and city sources', () => {
  it('gives no match for a Buffalo address against an Albany record with the same number and street', async () => {
    const albanyRow = { ...(nysFeed[0] as Record<string, unknown>), zip_code: '12207' };
    const net = transport({ stateRows: [albanyRow] });
    const result = await lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys] });
    expect(result).toEqual({ state: 'no-exact-match' });
  });

  it('gives could-not-confirm-utility when a state source and a city source both match', async () => {
    const net = transport();
    const result = await lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys, city] });
    expect(result).toEqual({
      state: 'could-not-confirm-utility',
      utilities: [
        { name: nys.name, publisherPage: nys.publisherPage },
        { name: city.name, publisherPage: city.publisherPage },
      ],
    });
  });

  it('gives source-unavailable when the state source times out while the city source matches', async () => {
    const net = transport({ stateReply: { latencyMs: 400 } });
    const result = await lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys, city], budgetMs: 100 });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(net.urls.some((u) => new URL(u).host === CITY_HOST)).toBe(true);
  });
});
