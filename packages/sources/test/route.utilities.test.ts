// Does not cover the order of the combiner rules, the time budget, the gate, or the live servers (see the other route tests).
// The recorded fixtures have no geography layers yet, so this file adds them to a recorded Census reply in memory.
// The building is Buffalo City Hall. The EPA reply and the second Census match are built here, since only their shape is checked.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { combine, lookupAddress } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { Answer, Deps, GeoCodes, LookupResult, SourceSpec } from '../src/types.js';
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
const NOWHERE: GeoCodes = { stateFips: '99', countyGeoid: '99001', placeGeoid: '9900000' };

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

function withGeographies(geo: GeoCodes) {
  const reply = structuredClone(nysGeocode);
  const layers: Record<string, unknown[]> = {
    States: [{ STATE: geo.stateFips }],
    Counties: [{ GEOID: geo.countyGeoid }],
  };
  if (geo.placeGeoid !== null) layers['Incorporated Places'] = [{ GEOID: geo.placeGeoid }];
  reply.result.addressMatches[0].geographies = layers;
  return reply;
}

interface Setup {
  census?: unknown;
  stateRows?: Record<string, unknown>[];
  epa?: unknown;
}

function transport(opts: Setup = {}) {
  const census = opts.census ?? withGeographies(BUFFALO);
  return createFakeFetch(withFieldList(nys, withFieldList(city, (url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      return { json: url.searchParams.get('address') === typed ? census : nysRowGeocode };
    }
    if (url.hostname === 'services.arcgis.com') return { json: opts.epa ?? { features: [] } };
    if (url.host === STATE_HOST) {
      if (!url.pathname.startsWith('/resource/')) return { json: nysLayer };
      return { json: opts.stateRows ?? nysFeed };
    }
    if (url.host === CITY_HOST) return { json: nysFeed };
    return undefined;
  })));
}

const withPage = (spec: SourceSpec, publisherPage: string): SourceSpec => ({ ...spec, publisherPage });

async function run(opts: Setup, specList: SourceSpec[], deps: Deps = {}): Promise<LookupResult> {
  const net = transport(opts);
  return lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock(), ...deps }, { specList });
}

const keysOf = (r: LookupResult): string[] => Object.keys(r).sort();

const ANSWER: Answer = {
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
};

describe('the publisher link of each utility', () => {
  it.each([
    ['http scheme', 'http://water.example.test/lead'],
    ['no scheme', 'water.example.test/lead'],
    ['text that does not parse', 'not a url'],
    ['a script scheme', 'javascript:alert(1)'],
    ['an empty string', ''],
  ])('gives source-unavailable when a link has %s', async (_name, page) => {
    expect(await run({}, [nys, withPage(city, page)])).toEqual({ state: 'source-unavailable' });
    expect(await run({}, [withPage(nys, page), city])).toEqual({ state: 'source-unavailable' });
  });

  it('returns the parser href, not the text the spec held', async () => {
    const result = await run({}, [
      withPage(nys, 'HTTPS://Water.Example.TEST:443/lead list'),
      withPage(city, 'https://city.example.test'),
    ]);
    expect(result).toEqual({
      state: 'could-not-confirm-utility',
      utilities: [
        { name: nys.name, publisherPage: 'https://water.example.test/lead%20list' },
        { name: city.name, publisherPage: 'https://city.example.test/' },
      ],
    });
  });

  it('keeps the utility names and order, with exactly a name and a link on each', async () => {
    const result = await run({}, [nys, city]);
    if (result.state !== 'could-not-confirm-utility') throw new Error(`expected a utility list, got ${result.state}`);
    expect(result.utilities.map((u) => u.name)).toEqual([nys.name, city.name]);
    for (const u of result.utilities) {
      expect(Object.keys(u).sort()).toEqual(['name', 'publisherPage']);
      expect(u.publisherPage).toBe(new URL(u.publisherPage).href);
      expect(u.publisherPage.startsWith('https://')).toBe(true);
    }
  });

  it('does not check the link of a source that gave no utility list', async () => {
    const result = await run({}, [withPage(nys, 'http://water.example.test/')]);
    expect(result.state).toBe('answer');
  });
});

describe('each non-answer holds its state and only its listed data', () => {
  it('address-not-found: the state alone, for a blank address and for no Census match', async () => {
    const blank = await lookupAddress({ address: '   ' }, { fetch: transport().fetch });
    expect(keysOf(blank)).toEqual(['state']);
    expect(blank.state).toBe('address-not-found');

    const none = structuredClone(nysGeocode);
    none.result.addressMatches = [];
    const result = await run({ census: none }, [nys]);
    expect(keysOf(result)).toEqual(['state']);
    expect(result.state).toBe('address-not-found');
  });

  it('confirm-address: the state and one choice', async () => {
    const net = transport();
    const result = await lookupAddress({ address: typed, confirm: ['1', 'NOT THE LINE ST, BUFFALO, NY, 14202'].join(' ') }, { fetch: net.fetch });
    expect(keysOf(result)).toEqual(['choices', 'state']);
    expect(result.state).toBe('confirm-address');
    if (result.state !== 'confirm-address') throw new Error(`expected confirm-address, got ${result.state}`);
    expect(result.choices).toHaveLength(1);
  });

  it('more-than-one-address: the state and the choices, with no cut flag when the list is short', async () => {
    const two = structuredClone(nysGeocode);
    const other = structuredClone(two.result.addressMatches[0]);
    other.matchedAddress = ['1', 'OTHER ST, BUFFALO, NY, 14202'].join(' ');
    two.result.addressMatches.push(other);
    const result = await run({ census: two }, [nys]);
    expect(keysOf(result)).toEqual(['choices', 'state']);
    expect(result.state).toBe('more-than-one-address');
    if (result.state !== 'more-than-one-address') throw new Error(`expected more-than-one-address, got ${result.state}`);
    expect(result.choices).toHaveLength(2);
  });

  it('no-exact-match: the state alone', async () => {
    const albanyRow = { ...(nysFeed[0] as Record<string, unknown>), zip_code: '12207' };
    const result = await run({ stateRows: [albanyRow] }, [nys]);
    expect(keysOf(result)).toEqual(['state']);
    expect(result.state).toBe('no-exact-match');
  });

  it('could-not-confirm-unique-match: the state alone', () => {
    const result = combine([{ state: 'could-not-confirm-unique-match' }, ANSWER], [nys, city]);
    expect(keysOf(result)).toEqual(['state']);
    expect(result.state).toBe('could-not-confirm-unique-match');
  });

  it('source-unavailable: the state alone, when a gate is closed and when a link is refused', async () => {
    const gated = await run({}, [nys], { beforeRequest: async () => false });
    expect(keysOf(gated)).toEqual(['state']);
    expect(gated.state).toBe('source-unavailable');

    const badLink = await run({}, [nys, withPage(city, 'http://water.example.test/')]);
    expect(keysOf(badLink)).toEqual(['state']);
    expect(badLink.state).toBe('source-unavailable');
  });

  it('not-covered: the state alone when EPA names no system', async () => {
    const result = await run({ census: withGeographies(NOWHERE) }, [nys, city]);
    expect(keysOf(result)).toEqual(['state']);
    expect(result.state).toBe('not-covered');
  });

  it('not-covered: the state and waterSystems when EPA names a system', async () => {
    const epa = { features: [{ attributes: { PWSID: 'NY1234567', PWS_Name: 'Example Water System' } }] };
    const result = await run({ census: withGeographies(NOWHERE), epa }, [nys, city]);
    expect(keysOf(result)).toEqual(['state', 'waterSystems']);
    expect(result).toEqual({ state: 'not-covered', waterSystems: [{ id: 'NY1234567', name: 'Example Water System' }] });
  });

  it('could-not-confirm-utility: the state and utilities, empty when the point has no geography', async () => {
    const both = await run({}, [nys, city]);
    expect(keysOf(both)).toEqual(['state', 'utilities']);
    expect(both.state).toBe('could-not-confirm-utility');

    const bare = structuredClone(nysGeocode);
    for (const m of bare.result.addressMatches) delete m.geographies;
    const noGeography = await run({ census: bare }, [nys, city]);
    expect(keysOf(noGeography)).toEqual(['state', 'utilities']);
    expect(noGeography).toEqual({ state: 'could-not-confirm-utility', utilities: [] });
  });

  it('carries no class or record data on any non-answer', async () => {
    const results: LookupResult[] = [
      combine([], []),
      combine([{ state: 'no-exact-match' }], [nys]),
      combine([{ state: 'could-not-confirm-unique-match' }], [nys]),
      combine([ANSWER, ANSWER], [nys, city]),
      await run({}, [nys, withPage(city, 'not a url')]),
    ];
    for (const r of results) {
      expect(r.state).not.toBe('answer');
      for (const banned of ['class', 'base', 'wholeLine', 'utilitySide', 'homeSide', 'recordCount', 'matchedAddress']) {
        expect(Object.keys(r)).not.toContain(banned);
      }
    }
  });
});
