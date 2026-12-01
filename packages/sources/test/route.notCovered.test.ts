// Does not cover the combiner, the time budget, EPA reply parsing (epa.test.ts) or a source that is in the list.
// The recorded Denver geocode.json has no geography layers yet, so they are added here in memory.
// Denver's own spec is left out of the list, so the address is in a place no listed source covers.
// EPA replies are built here from the two field names epa.ts reads, because a live service cannot be made to time out on cue.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { candidatesFor, lookupAddress } from '../src/route.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';

const CENSUS_HOST = 'geocoding.geo.census.gov';
const EPA_HOST = 'services.arcgis.com';

const denver = specs.get('denver') as SourceSpec;
const others: SourceSpec[] = [...specs.values()].filter((s) => s.key !== 'denver');

type Json = any;

function recordedGeocode(): Json {
  const path = fileURLToPath(new URL('./fixtures/denver/geocode.json', import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Layer names and fields are the ones geocode.ts reads. The codes are Denver's own, taken from its spec.
function withGeography(edit?: (match: Json) => void): Json {
  const body = recordedGeocode();
  const match = body.result.addressMatches[0];
  const place = (denver.locality.placeGeoids as readonly string[])[0] as string;
  match.geographies = {
    States: [{ STATE: denver.locality.stateFips }],
    Counties: [{ GEOID: '08031' }],
    'Incorporated Places': [{ GEOID: place }],
  };
  edit?.(match);
  return body;
}

function epaReply(names: readonly string[]): Scripted {
  const features = names.map((name, i) => ({ attributes: { PWSID: `CO011600${i + 1}`, PWS_Name: name } }));
  return { json: { features } };
}

function network(geocodeBody: Json, epa: Scripted) {
  return createFakeFetch((url) => {
    if (url.hostname === CENSUS_HOST) return { json: geocodeBody };
    if (url.hostname === EPA_HOST && url.pathname.includes('Water_System_Boundaries')) return epa;
    return undefined;
  });
}

function typed(body: Json): { address: string; confirm: string } {
  const line = body.result.addressMatches[0].matchedAddress as string;
  return { address: body.result.input.address.address as string, confirm: line };
}

function hostsCalled(urls: readonly string[]): string[] {
  return urls.map((u) => new URL(u).hostname);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('lookupAddress, address outside every listed source', () => {
  it('lists no candidate for the recorded Denver geography', () => {
    const geo = withGeography().result.addressMatches[0].geographies;
    expect(geo.States[0].STATE).toBe('08');
    expect(candidatesFor({ stateFips: '08', countyGeoid: '08031', placeGeoid: geo['Incorporated Places'][0].GEOID }, others)).toEqual([]);
  });

  it('keeps the state not-covered when EPA names a utility that has a source, and calls no source', async () => {
    const body = withGeography();
    const net = network(body, epaReply([denver.name]));
    const result = await lookupAddress(typed(body), { fetch: net.fetch }, { specList: others });

    expect(result.state).toBe('not-covered');
    expect(result).toEqual({ state: 'not-covered', waterSystems: [{ id: 'CO0116001', name: denver.name }] });
    expect(Object.keys(result)).not.toContain('class');
    const hosts = hostsCalled(net.urls);
    expect(hosts.filter((h) => h === CENSUS_HOST)).toHaveLength(1);
    expect(hosts.filter((h) => h === EPA_HOST)).toHaveLength(1);
    expect(net.urls.some((u) => u.includes('LRP_Inventory'))).toBe(false);
    expect(net.urls).toHaveLength(2);
  });

  it('keeps the state not-covered, with no water systems, when EPA times out', async () => {
    vi.useFakeTimers();
    const body = withGeography();
    const net = network(body, { fault: 'timeout' });
    const pending = lookupAddress(typed(body), { fetch: net.fetch }, { specList: others });
    await vi.advanceTimersByTimeAsync(9_000);
    const result = await pending;

    expect(result).toEqual({ state: 'not-covered' });
    expect(hostsCalled(net.urls)).toEqual([CENSUS_HOST, EPA_HOST]);
  });

  it('makes no EPA call when Census gave no point', async () => {
    const body = withGeography((m) => {
      delete m.coordinates;
    });
    const net = network(body, epaReply([denver.name]));
    const result = await lookupAddress(typed(body), { fetch: net.fetch }, { specList: others });

    expect(result).toEqual({ state: 'not-covered' });
    expect(hostsCalled(net.urls)).toEqual([CENSUS_HOST]);
  });

  it('gives could-not-confirm-utility and calls no source when Census gave no geography', async () => {
    const body = withGeography((m) => {
      delete m.geographies;
    });
    const net = network(body, epaReply([denver.name]));
    const result = await lookupAddress(typed(body), { fetch: net.fetch }, { specList: others });

    expect(result).toEqual({ state: 'could-not-confirm-utility', utilities: [] });
    expect(hostsCalled(net.urls)).toEqual([CENSUS_HOST]);
  });
});
