// Does not cover the gate's own limits or counts, the time budget, the combiner rules, or the live servers.
// The Census replies are recorded fixtures with geography layers added in memory, because the recorded files have none yet.
// The EPA reply is an empty feature list built here, since only the gate label and the request count are checked.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rowPasses, GeocoderFailed } from '../src/confirm.js';
import { sourceAsOf } from '../src/asof.js';
import { queryCandidates, queryCount } from '../src/feed.js';
import { lookupAddress } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { freshClock, liveSpec, withFieldList } from './helpers/fieldListStub.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

function spec(key: string): SourceSpec {
  const found = specFor(key);
  if (found === undefined) throw new Error(`test setup: no spec for ${key}`);
  return found;
}

const detroit = liveSpec(spec('detroit'));
const TARGET = '2 WOODWARD AVE, DETROIT, MI, 48226';

type Geography = { state: string; county: string; place: string };
const IN_DETROIT: Geography = { state: '26', county: '26163', place: '2622000' };
const NOWHERE: Geography = { state: '99', county: '99001', place: '9900000' };

function geocodeReply(geo: Geography): unknown {
  const reply = fixture('geocode-2-woodward.json');
  reply.result.addressMatches[0].geographies = {
    States: [{ STATE: geo.state }],
    Counties: [{ GEOID: geo.county }],
    'Incorporated Places': [{ GEOID: geo.place }],
  };
  return reply;
}

const HOST_LABEL: Record<string, string> = {
  'geocoding.geo.census.gov': 'census',
  'services.arcgis.com': 'epa',
  'utility.arcgis.com': 'detroit',
};

// A scripted outside world with a gate. `allow` decides each gate call from its label and its turn for that label.
function world(geo: Geography, allow: (label: string, turn: number) => boolean) {
  const log: string[] = [];
  const turns = new Map<string, number>();
  const fake = createFakeFetch(withFieldList(detroit, (url) => {
    if (url.hostname === 'geocoding.geo.census.gov') return { json: geocodeReply(geo) };
    if (url.hostname === 'utility.arcgis.com') return { json: fixture('feed-candidates-2-woodward.json') };
    if (url.hostname === 'services.arcgis.com') return { json: { features: [] } };
    return undefined;
  }));
  const deps: Deps = {
    now: freshClock(),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      log.push(`fetch:${HOST_LABEL[new URL(raw).hostname] ?? 'unknown'}`);
      return fake.fetch(input, init);
    }) as typeof fetch,
    beforeRequest: async (label) => {
      const turn = turns.get(label) ?? 0;
      turns.set(label, turn + 1);
      log.push(`gate:${label}`);
      return allow(label, turn);
    },
  };
  return { deps, log, fake };
}

const count = (log: readonly string[], entry: string): number => log.filter((e) => e === entry).length;

describe('the gate on the route', () => {
  it('names the gate calls census, then the spec key, then census for each row confirmation', async () => {
    const w = world(IN_DETROIT, () => true);
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result.state).toBe('answer');
    const labels = w.log.filter((e) => e.startsWith('gate:')).map((e) => e.slice(5));
    expect(labels[0]).toBe('census');
    // The field list read and the candidate read are each gated with the spec key.
    expect(labels[1]).toBe('detroit');
    expect(labels[2]).toBe('detroit');
    expect(labels.slice(3).every((l) => l === 'census')).toBe(true);
    expect(labels).toHaveLength(3 + 3);
    expect(labels).not.toContain('epa');
  });

  it('puts a gate call before every fetch, with the label of that fetch', async () => {
    const runs = [
      world(IN_DETROIT, () => true),
      world(NOWHERE, () => true),
      world(IN_DETROIT, (label, turn) => !(label === 'census' && turn === 1)),
    ];
    for (const w of runs) {
      await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
      const open = new Map<string, number>();
      for (const entry of w.log) {
        const [kind, label] = entry.split(':') as [string, string];
        if (kind === 'gate') {
          open.set(label, (open.get(label) ?? 0) + 1);
        } else {
          const left = open.get(label) ?? 0;
          expect(left, `fetch to ${label} had no gate call before it`).toBeGreaterThan(0);
          open.set(label, left - 1);
        }
      }
      expect(w.fake.calls()).toBeGreaterThan(0);
    }
  });

  it('sends nothing when the census gate is false, and gives source-unavailable', async () => {
    const w = world(IN_DETROIT, () => false);
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(w.log).toEqual(['gate:census']);
    expect(w.fake.calls()).toBe(0);
  });

  it('sends nothing to the city when its spec-key gate is false, and gives source-unavailable', async () => {
    const w = world(IN_DETROIT, (label) => label !== 'detroit');
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(w.log).toEqual(['gate:census', 'fetch:census', 'gate:detroit']);
  });

  it('counts one gated-off source as unavailable even when another source answers', async () => {
    const twin: SourceSpec = { ...detroit, key: 'detroit-twin', order: detroit.order + 1 };
    const w = world(IN_DETROIT, (label) => label !== 'detroit-twin');
    const result = await lookupAddress(
      { address: '2 Woodward Ave, Detroit, MI 48226' },
      w.deps,
      { specList: [detroit, twin] },
    );
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(count(w.log, 'gate:detroit-twin')).toBe(1);
    expect(w.log).not.toContain('fetch:epa');
  });

  it('stops at the first false row-confirmation gate and gives source-unavailable', async () => {
    const w = world(IN_DETROIT, (label, turn) => !(label === 'census' && turn >= 1));
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(count(w.log, 'fetch:census')).toBe(1);
    expect(count(w.log, 'fetch:detroit')).toBe(2);
  });

  it('gates the EPA call with epa when no source covers the place, and sends it once', async () => {
    const w = world(NOWHERE, () => true);
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result).toEqual({ state: 'not-covered' });
    expect(w.log).toEqual(['gate:census', 'fetch:census', 'gate:epa', 'fetch:epa']);
  });

  it('skips the EPA call, and still says not-covered, when the epa gate is false', async () => {
    const w = world(NOWHERE, (label) => label !== 'epa');
    const result = await lookupAddress({ address: '2 Woodward Ave, Detroit, MI 48226' }, w.deps, { specList: [detroit] });
    expect(result).toEqual({ state: 'not-covered' });
    expect(w.log).toEqual(['gate:census', 'fetch:census', 'gate:epa']);
  });
});

describe('the gate on row confirmation', () => {
  const home = { suffix: null, town: 'DETROIT', zip: '48226' };
  const row = { PROPERTYADDRESS: '2 WOODWARD AVENUE' } as never;

  it('gates the row geocode call with census, once, before it is sent', async () => {
    const w = world(IN_DETROIT, () => true);
    expect(await rowPasses(detroit, row, home, TARGET, w.deps)).toBe('keep');
    expect(w.log).toEqual(['gate:census', 'fetch:census']);
  });

  it('throws GeocoderFailed and sends nothing when the census gate is false', async () => {
    const w = world(IN_DETROIT, () => false);
    await expect(rowPasses(detroit, row, home, TARGET, w.deps)).rejects.toBeInstanceOf(GeocoderFailed);
    expect(w.log).toEqual(['gate:census']);
    expect(w.fake.calls()).toBe(0);
  });

  it('calls no gate for a row that is settled before any geocode call', async () => {
    const w = world(IN_DETROIT, () => true);
    const blank = { PROPERTYADDRESS: '' } as never;
    expect(await rowPasses(detroit, blank, home, TARGET, w.deps)).toBe('unconfirmed-address-unusable');
    expect(w.log).toEqual([]);
  });
});

describe('the gate on the city feed', () => {
  it.each(['detroit', 'akron', 'norfolk', 'pittsburgh'])('labels a count read with the spec key for %s', async (key) => {
    const w = world(IN_DETROIT, () => true);
    await queryCount(spec(key), undefined, w.deps);
    expect(w.log[0]).toBe(`gate:${key}`);
  });

  it.each(['detroit', 'akron'])('sends nothing and reads as unreachable when the gate is false for %s', async (key) => {
    const w = world(IN_DETROIT, () => false);
    expect(await queryCount(spec(key), undefined, w.deps)).toEqual({ kind: 'failed', reason: 'network' });
    expect(await queryCandidates(spec(key), '1=1', w.deps)).toEqual({ kind: 'failed', reason: 'network' });
    expect(w.log).toEqual([`gate:${key}`, `gate:${key}`]);
    expect(w.fake.calls()).toBe(0);
  });
});

describe('the gate on the source date', () => {
  it('labels the layer read with the spec key and reads date unavailable when it is false', async () => {
    const open = world(IN_DETROIT, () => true);
    await sourceAsOf(spec('akron'), open.deps);
    expect(open.log[0]).toBe('gate:akron');

    const shut = world(IN_DETROIT, () => false);
    expect(await sourceAsOf(spec('akron'), shut.deps)).toBe('date unavailable');
    expect(shut.log).toEqual(['gate:akron']);
    expect(shut.fake.calls()).toBe(0);
  });
});
