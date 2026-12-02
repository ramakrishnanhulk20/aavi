// Does not cover how Census lines are compared in canonical form (see route.confirm.property.test.ts), the combiner, the time budget, the gate, or EPA.
// Denver's recorded Census replies carry no geography layers until task 13, so the layers are added in memory.
// Only a public building is used. No fixture file is written.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lookupAddress } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { freshClock, liveSpec, withFieldList } from './helpers/fieldListStub.js';
import type { Scripted } from './helpers/fakeFetch.js';

const ROOT = fileURLToPath(new URL('./fixtures/denver/', import.meta.url));
const read = (file: string): any => JSON.parse(readFileSync(`${ROOT}${file}`, 'utf8'));

const CENSUS_HOST = 'geocoding.geo.census.gov';
const denver = liveSpec(specFor('denver') as SourceSpec);
const TYPED = '10 W 14th Ave Pkwy, Denver, CO 80204';
const LINE: string = read('geocode.json').result.addressMatches[0].matchedAddress;

// Denver's own codes, so the one city source is chosen. Copied from the recorded reply, then edited.
function withGeography(body: any): any {
  const copy = structuredClone(body);
  for (const m of copy.result.addressMatches) {
    m.geographies = {
      States: [{ STATE: '08' }],
      Counties: [{ GEOID: '08031' }],
      'Incorporated Places': [{ GEOID: '0820000' }],
    };
  }
  return copy;
}

interface Traffic {
  fetch: typeof fetch;
  urls: string[];
  bodies: string[];
  census: () => number;
}

// Census answers the typed address with the recorded Denver line. The city gets the recorded rows.
function denverTraffic(censusBody?: any): Traffic {
  const home = withGeography(read('geocode.json'));
  const byInput = new Map<string, any>([[TYPED, censusBody ?? home]]);
  for (let n = 1; n <= 2; n++) {
    const body = read(`geocode-candidate-${n}.json`);
    byInput.set(body.result.input.address.address, body);
  }
  const candidates = read('feed-candidates.json');
  const fake = createFakeFetch(withFieldList(denver, (url): Scripted | undefined => {
    if (url.hostname === CENSUS_HOST) {
      const body = byInput.get(url.searchParams.get('address') ?? '');
      return body === undefined ? { json: { result: { addressMatches: [] } } } : { json: body };
    }
    if (url.hostname === 'services.arcgis.com' && url.pathname.endsWith('/query')) return { json: candidates };
    return undefined;
  }));
  const bodies: string[] = [];
  const wrapped = ((input: any, init?: RequestInit) => {
    if (init?.body !== undefined && init.body !== null) bodies.push(String(init.body));
    return fake.fetch(input, init);
  }) as typeof fetch;
  return {
    fetch: wrapped,
    urls: fake.urls,
    bodies,
    census: () => fake.urls.filter((u) => new URL(u).hostname === CENSUS_HOST).length,
  };
}

// The confirm text in the forms a request could carry it: raw, percent-encoded and form-encoded.
function forms(text: string): string[] {
  return [text, encodeURIComponent(text), new URLSearchParams({ q: text }).toString().slice(2)];
}

function expectNeverSent(net: Traffic, confirm: string): void {
  const sent = [...net.urls, ...net.bodies];
  for (const part of forms(confirm.trim())) {
    for (const item of sent) expect(item).not.toContain(part);
  }
}

describe('a confirm string that does not pick the one match', () => {
  const wrong: ReadonlyArray<readonly [string, string]> = [
    ['one Census did not return', ['999', 'NOWHERE ST, DENVER, CO, 80204'].join(' ')],
    ['one offered for a different typed address', read('../geocode-2-woodward.json').result.addressMatches[0].matchedAddress],
    ['one that differs only in a directional', LINE.replace(' W ', ' E ')],
  ];

  it.each(wrong)('%s gives confirm-address again with the returned line, and calls no city', async (_name, confirm) => {
    expect(confirm).not.toBe(LINE);
    const net = denverTraffic();
    const result = await lookupAddress({ address: TYPED, confirm }, { fetch: net.fetch });

    expect(result).toEqual({ state: 'confirm-address', choices: [LINE] });
    expect(net.census()).toBe(1);
    expect(net.urls).toHaveLength(1);
    expectNeverSent(net, confirm);
  });

  it('the directional case differs from the returned line in that one letter only', () => {
    const confirm = LINE.replace(' W ', ' E ');
    expect(confirm.length).toBe(LINE.length);
    expect(confirm).toBe(['10', 'E 14TH AVE, DENVER, CO, 80204'].join(' '));
  });
});

describe('a confirm string equal to the returned line', () => {
  it('goes on to the city, calls Census once, and never sends the confirm text to the city', async () => {
    const confirm = `  ${LINE.toLowerCase().replace(/ /g, '  ')}  `;
    const net = denverTraffic();
    const result = await lookupAddress({ address: TYPED, confirm }, { fetch: net.fetch, now: freshClock() }, { specList: [denver] });

    expect(result.state).toBe('answer');
    expect(net.census()).toBeGreaterThanOrEqual(1);
    const typedCalls = net.urls.filter((u) => new URL(u).searchParams.get('address') === TYPED);
    expect(typedCalls).toHaveLength(1);
    const cityUrls = net.urls.filter((u) => new URL(u).hostname !== CENSUS_HOST);
    expect(cityUrls.length).toBeGreaterThan(0);
    expectNeverSent({ ...net, urls: cityUrls }, confirm);
    expectNeverSent(net, confirm);
  });
});

describe('argument limits', () => {
  const badAddresses: readonly unknown[] = [undefined, null, 42, true, {}, ['10 W 14th Ave'], '', '   ', 'x'.repeat(101)];

  it.each(badAddresses.map((a) => [String(JSON.stringify(a) ?? 'undefined').slice(0, 20), a] as const))(
    'address %s gives address-not-found and makes no call',
    async (_name, address) => {
      const net = denverTraffic();
      const result = await lookupAddress({ address }, { fetch: net.fetch });
      expect(result).toEqual({ state: 'address-not-found' });
      expect(net.urls).toHaveLength(0);
    },
  );

  it('accepts an address of exactly 100 characters and reaches Census', async () => {
    const net = denverTraffic();
    await lookupAddress({ address: 'x'.repeat(100) }, { fetch: net.fetch });
    expect(net.census()).toBe(1);
  });

  const badConfirms: readonly unknown[] = [42, null, {}, ['a'], 'x'.repeat(201)];

  it.each(badConfirms.map((c) => [String(JSON.stringify(c)).slice(0, 20), c] as const))(
    'confirm %s gives address-not-found and makes no call',
    async (_name, confirm) => {
      const net = denverTraffic();
      const result = await lookupAddress({ address: TYPED, confirm }, { fetch: net.fetch, now: freshClock() }, { specList: [denver] });
      expect(result).toEqual({ state: 'address-not-found' });
      expect(net.urls).toHaveLength(0);
    },
  );

  it('accepts a confirm of exactly 200 characters and reaches Census once', async () => {
    const confirm = 'x'.repeat(200);
    const net = denverTraffic();
    const result = await lookupAddress({ address: TYPED, confirm }, { fetch: net.fetch, now: freshClock() }, { specList: [denver] });
    expect(result).toEqual({ state: 'confirm-address', choices: [LINE] });
    expect(net.census()).toBe(1);
    expectNeverSent(net, confirm);
  });
});
