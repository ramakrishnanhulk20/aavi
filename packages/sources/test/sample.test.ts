// Does not cover live Feed paging or timing. The Feed and the Geocoder are scripted, and the clock is replaced.
// Every address is built at run time. None is written in this file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { formatSummary, parseCount, runSample, SAMPLE_STATES } from '../src/sample.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Route } from './helpers/fakeFetch.js';

const spec = detroitSpec;

function makeAddresses(n: number): string[] {
  const seen = new Set<string>();
  while (seen.size < n) {
    const [number, street] = fc.sample(
      fc.tuple(fc.integer({ min: 1, max: 99999 }), fc.stringMatching(/^[A-Z]{4,9}$/)),
      1,
    )[0]!;
    seen.add(`${number} ${street} ST`);
  }
  return [...seen];
}

// Feed route over a fixed list. The Geocoder finds nothing, so each lookup ends as address-not-found.
function route(addresses: string[], onGeocode?: (asked: string) => void): Route {
  return (url) => {
    if (url.href.startsWith(spec.endpoint)) {
      const p = url.searchParams;
      if (p.get('returnCountOnly') === 'true') return { json: { count: addresses.length } };
      const offset = Number(p.get('resultOffset'));
      const address = addresses[offset];
      return { json: { features: address === undefined ? [] : [{ attributes: { [spec.addressField]: address } }] } };
    }
    onGeocode?.(url.searchParams.get('address') ?? '');
    return { json: { result: { addressMatches: [] } } };
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('sample row requests', () => {
  it('asks for one row, ordered by OBJECTID, with only the address field and the exclusion clause', async () => {
    const addresses = makeAddresses(3);
    const fake = createFakeFetch(route(addresses));
    await runSample(spec, 3, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    const rowUrls = fake.urls.map((u) => new URL(u)).filter(
      (u) => u.href.startsWith(spec.endpoint) && u.searchParams.get('returnCountOnly') !== 'true',
    );
    expect(rowUrls).toHaveLength(3);
    if (!spec.exclude) throw new Error('the Detroit spec must declare an exclusion');
    const { field, value } = spec.exclude;
    const exclusion = `(${field} IS NULL OR ${field} <> '${value}')`;
    for (const u of rowUrls) {
      expect(u.searchParams.get('outFields')).toBe('PROPERTYADDRESS');
      expect(u.searchParams.get('orderByFields')).toBe('OBJECTID');
      expect(u.searchParams.get('resultRecordCount')).toBe('1');
      expect(u.searchParams.get('where')).toBe(exclusion);
    }
    const countUrl = fake.urls.map((u) => new URL(u)).find((u) => u.searchParams.get('returnCountOnly') === 'true');
    expect(countUrl?.searchParams.get('where')).toBe(exclusion);
  });

  it('ends every lookup input with ", Detroit, MI"', async () => {
    const addresses = makeAddresses(4);
    const asked: string[] = [];
    const fake = createFakeFetch(route(addresses, (a) => asked.push(a)));
    await runSample(spec, 4, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(asked).toHaveLength(4);
    for (const input of asked) expect(input.endsWith(', Detroit, MI')).toBe(true);
    expect(asked.map((a) => a.slice(0, -', Detroit, MI'.length)).sort()).toEqual([...addresses].sort());
  });
});

describe('sample selection against the row count', () => {
  it('selects fewer rows than requested when the Feed has fewer', async () => {
    const addresses = makeAddresses(2);
    const fake = createFakeFetch(route(addresses));
    const summary = await runSample(spec, 5, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(summary.selected).toBe(2);
    expect(summary.counts['address-not-found']).toBe(2);
    const rowCalls = fake.urls.filter((u) => u.includes('resultOffset=')).length;
    expect(rowCalls).toBe(2);
  });

  it('skips an offset past the end and does not count it', async () => {
    const addresses = makeAddresses(2);
    const shrunk: Route = (url, call) => {
      const scripted = route(addresses)(url, call);
      // The count call reports three rows, but only two exist when the rows are read.
      if (url.searchParams.get('returnCountOnly') === 'true') return { json: { count: 3 } };
      return scripted;
    };
    const fake = createFakeFetch(shrunk);
    const summary = await runSample(spec, 3, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(summary.selected).toBe(2);
    expect(Object.values(summary.counts).reduce((a, b) => a + b, 0)).toBe(2);
    expect(fake.urls.filter((u) => u.includes('resultOffset=')).length).toBe(3);
  });
});

describe('sample with a town', () => {
  const townSpec = { ...detroitSpec, cityField: 'CITYNAME', locality: { city: "O'Fallon", state: 'MO' } };

  it('asks only for rows of the spec city, in the count and in every row request', async () => {
    const fake = createFakeFetch(route(makeAddresses(2)));
    await runSample(townSpec, 2, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    const feedUrls = fake.urls.map((u) => new URL(u)).filter((u) => u.href.startsWith(spec.endpoint));
    expect(feedUrls).toHaveLength(3);
    for (const u of feedUrls) {
      expect(u.searchParams.get('where')).toMatch(/ AND UPPER\(CITYNAME\) = 'O''FALLON'$/);
    }
  });

  it('refuses a city that cannot be quoted, sends no request and gives bad-spec', async () => {
    const fake = createFakeFetch(route(makeAddresses(1)));
    const refused = { ...townSpec, locality: { city: 'Bad%City', state: 'MO' } };

    await expect(runSample(refused, 1, { fetch: fake.fetch })).rejects.toMatchObject({ kind: 'bad-spec' });
    expect(fake.urls).toHaveLength(0);
  });

  it('keeps the count range of 1 to 100', () => {
    expect(parseCount('1')).toBe(1);
    expect(parseCount('100')).toBe(100);
    for (const bad of ['0', '101', '-1', '05', '+5', '5.0', ' 5', '', 'abc']) expect(parseCount(bad)).toBeNull();
  });

  it('leaves the Detroit request without a city clause', async () => {
    const fake = createFakeFetch(route(makeAddresses(1)));
    await runSample(spec, 1, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    const { field, value } = spec.exclude!;
    for (const u of fake.urls.map((x) => new URL(x)).filter((x) => x.href.startsWith(spec.endpoint))) {
      expect(u.searchParams.get('where')).toBe(`(${field} IS NULL OR ${field} <> '${value}')`);
    }
  });
});

describe('sample summary table', () => {
  it('has six state rows and a median rounded to a whole millisecond', async () => {
    const counts = Object.fromEntries(SAMPLE_STATES.map((s, i) => [s, i])) as Record<(typeof SAMPLE_STATES)[number], number>;
    const text = formatSummary(15, counts, 1.4);
    const lines = text.split('\n');

    expect(lines[0]).toBe('selected: 15');
    expect(lines.slice(1, 7)).toEqual(SAMPLE_STATES.map((s, i) => `${s}: ${i}`));
    expect(SAMPLE_STATES).toHaveLength(6);
    expect(lines[7]).toBe('median ms per lookup: 1');
    expect(lines).toHaveLength(8);
  });

  it('reports a median of 1.5 ms as 2 ms', async () => {
    // Two lookups of 1 ms and 2 ms. The clock is read once before and once after each lookup.
    const reads = [0, 1, 10, 12];
    vi.spyOn(performance, 'now').mockImplementation(() => reads.shift() ?? 0);
    const fake = createFakeFetch(route(makeAddresses(2)));
    const summary = await runSample(spec, 2, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(summary.medianMs).toBe(2);
    expect(Number.isInteger(summary.medianMs)).toBe(true);
  });
});
