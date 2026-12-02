// Does not cover live Feed paging or timing. The Feed and the Geocoder are scripted, and the clock is replaced.
// Every address is built at run time. None is written in this file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { formatSummary, parseCount, runSample, SAMPLE_STATES } from '../src/sample.js';
import { detroitSpec, specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Route } from './helpers/fakeFetch.js';
import { rowIdFor, twoStepReply } from './helpers/rowIds.js';
import { createCkanServer } from './helpers/ckanServer.js';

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
  const townSpec = { ...detroitSpec, cityField: 'CITYNAME', locality: { city: "O'Fallon", state: 'MO', stateFips: '29', placeGeoids: ['2965000'] } };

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
    const refused = { ...townSpec, locality: { city: 'Bad%City', state: 'MO', stateFips: '29', placeGeoids: ['2965000'] } };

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

describe('sample of a Socrata spec with a ZIP column', () => {
  const nys = specFor('nys') as SourceSpec;
  type NysRow = { street_address?: string; zip_code?: string | null };

  // Feed route over fixed rows. The count is text, as Socrata sends it.
  function nysRoute(rows: NysRow[], onGeocode?: (asked: string) => void): Route {
    return (url) => {
      if (url.href.startsWith(nys.endpoint)) {
        const p = url.searchParams;
        if (p.get('$select') === 'count(*) as n') return { json: [{ n: String(rows.length) }] };
        return twoStepReply(url, rows);
      }
      onGeocode?.(url.searchParams.get('address') ?? '');
      return { json: { result: { addressMatches: [] } } };
    };
  }

  it('reads each row in two steps: the id by position, then the address fields by id', async () => {
    const [a, b] = makeAddresses(2);
    const fake = createFakeFetch(nysRoute([{ street_address: a, zip_code: '10001' }, { street_address: b, zip_code: '10002' }]));
    await runSample(nys, 2, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    const rowUrls = fake.urls.map((u) => new URL(u)).filter(
      (u) => u.href.startsWith(nys.endpoint) && u.searchParams.get('$select') !== 'count(*) as n',
    );
    expect(rowUrls).toHaveLength(4);
    const stepOne = rowUrls.filter((u) => u.searchParams.get('$select') === ':id');
    const stepTwo = rowUrls.filter((u) => u.searchParams.get('$select') !== ':id');
    expect(stepOne).toHaveLength(2);
    expect(stepTwo).toHaveLength(2);
    for (const u of stepOne) {
      expect([...u.searchParams.keys()].sort()).toEqual(['$limit', '$offset', '$order', '$select']);
      expect(u.searchParams.get('$order')).toBe(':id');
      expect(u.searchParams.get('$limit')).toBe('1');
    }
    expect(stepOne.map((u) => u.searchParams.get('$offset')).sort()).toEqual(['0', '1']);
    for (const u of stepTwo) {
      expect([...u.searchParams.keys()].sort()).toEqual(['$limit', '$select', '$where']);
      expect(u.searchParams.get('$select')).toBe('street_address,zip_code');
      expect(u.searchParams.get('$limit')).toBe('1');
    }
    expect(stepTwo.map((u) => u.searchParams.get('$where')).sort()).toEqual(
      [0, 1].map((i) => `:id = '${rowIdFor(i)}'`),
    );
  });
  it('counts a refused row id as unresolved and makes no second request or lookup for it', async () => {
    const asked: string[] = [];
    const fake = createFakeFetch((url) => {
      const p = url.searchParams;
      if (url.href.startsWith(nys.endpoint) && p.get('$select') === ':id') {
        return { json: [{ ':id': "row-ab12.cd34_ef56' OR 1=1" }] };
      }
      return nysRoute([{ street_address: makeAddresses(1)[0], zip_code: '10001' }], (x) => asked.push(x))(url, 0);
    });
    const summary = await runSample(nys, 1, { fetch: fake.fetch, randomInt: () => 0 });
    expect(summary.unresolved).toBe(1);
    expect(summary.selected).toBe(0);
    expect(asked).toEqual([]);
    const selects = fake.urls.map((u) => new URL(u).searchParams.get('$select'));
    expect(selects.sort()).toEqual([':id', 'count(*) as n']);
  });  it('types "<address>, NY <ZIP>" into the lookup', async () => {
    const addresses = makeAddresses(3);
    const rows = addresses.map((street_address, i) => ({ street_address, zip_code: String(10001 + i) }));
    const asked: string[] = [];
    const fake = createFakeFetch(nysRoute(rows, (a) => asked.push(a)));
    const summary = await runSample(nys, 3, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(summary.selected).toBe(3);
    expect(summary.unresolved).toBe(0);
    expect(asked.sort()).toEqual(rows.map((r) => `${r.street_address}, NY ${r.zip_code}`).sort());
  });

  it('counts a row with a blank ZIP as unresolved and makes no lookup for it', async () => {
    const [a, b, c, d] = makeAddresses(4);
    const rows: NysRow[] = [
      { street_address: a, zip_code: '10001' },
      { street_address: b, zip_code: '   ' },
      { street_address: c, zip_code: '' },
      { street_address: d },
    ];
    const asked: string[] = [];
    const fake = createFakeFetch(nysRoute(rows, (x) => asked.push(x)));
    const summary = await runSample(nys, 4, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(asked).toEqual([`${a}, NY 10001`]);
    expect(summary.unresolved).toBe(3);
    expect(summary.selected).toBe(1);
    expect(Object.values(summary.counts).reduce((x, y) => x + y, 0)).toBe(1);
  });
});

describe('sample of a CKAN spec with a second table', () => {
  const pittsburgh = specFor('pittsburgh') as SourceSpec;
  const LEAD = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
  const ADDRESSES = '65855e14-549e-4992-b5be-d629afc676fa';
  type Parcel = { id: number; number?: unknown; street?: unknown; zip?: unknown; noRecord?: boolean };

  function serverFor(parcels: Parcel[]) {
    const leadRows = parcels.map((p) => ({ _id: p.id, parcel_id: `P${p.id}`, public_status: 'UNKNOWN', private_status: 'UNKNOWN' }));
    const rows = parcels
      .filter((p) => p.noRecord !== true)
      .map((p) => ({
        PARID: `P${p.id}`,
        PROPERTYHOUSENUM: p.number,
        PROPERTYADDRESS: p.street,
        PROPERTYZIP: p.zip,
      }));
    const server = createCkanServer({
      leadResource: LEAD,
      leadRows,
      address: { resource: ADDRESSES, rows, leadKey: 'parcel_id', key: 'PARID' },
    });
    const asked: string[] = [];
    const fake = createFakeFetch((url, call) => {
      if (url.host === 'geocoding.geo.census.gov') {
        asked.push(url.searchParams.get('address') ?? '');
        return { json: { result: { addressMatches: [] } } };
      }
      return server.route(url, call);
    });
    return { server, fake, asked };
  }

  it('reads the range once, reads rows by _id and types "<address>, PA <ZIP>" into the lookup', async () => {
    const streets = makeAddresses(3);
    const parcels: Parcel[] = streets.map((street, i) => ({
      id: 10 + i,
      number: String(i + 1),
      street,
      zip: String(15201 + i),
    }));
    const { server, fake, asked } = serverFor(parcels);
    const summary = await runSample(pittsburgh, 3, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(server.kinds.filter((k) => k === 'range')).toHaveLength(1);
    expect(server.kinds.filter((k) => k === 'sample-row')).toHaveLength(3);
    expect(server.kinds.filter((k) => k === 'count')).toHaveLength(0);
    expect(summary.selected).toBe(3);
    expect(summary.unresolved).toBe(0);
    expect(asked.sort()).toEqual(parcels.map((p) => `${p.number} ${p.street}, PA ${p.zip}`).sort());
  });

  it('writes the sample-row request as the golden SQL', async () => {
    const [street] = makeAddresses(1);
    const { server, fake } = serverFor([{ id: 7, number: '1', street, zip: '15201' }]);
    await runSample(pittsburgh, 1, { fetch: fake.fetch, randomInt: () => 0 });

    expect(server.sqls.filter((s, i) => server.kinds[i] === 'range')).toEqual([
      `SELECT min(l."_id") AS lo, max(l."_id") AS hi FROM "${LEAD}" l`,
    ]);
    expect(server.sqls.filter((s, i) => server.kinds[i] === 'sample-row')).toEqual([
      `SELECT a."PROPERTYADDRESS", a."PROPERTYHOUSENUM", a."PROPERTYFRACTION", a."PROPERTYUNIT", a."PROPERTYZIP" FROM "${ADDRESSES}" a JOIN "${LEAD}" l ON l."parcel_id" = a."PARID" WHERE l."_id" = 7 LIMIT 1`,
    ]);
  });

  it('counts no record, a blank number, a blank street and a blank ZIP as unresolved with no lookup', async () => {
    const [a, b, c, d, e] = makeAddresses(5);
    const parcels: Parcel[] = [
      { id: 1, number: '1', street: a, zip: '15201' },
      { id: 2, noRecord: true },
      { id: 3, number: '  ', street: b, zip: '15202' },
      { id: 4, number: '4', street: ' ', zip: '15203' },
      { id: 5, number: '5', street: c, zip: '   ' },
      { id: 6, number: '6', street: d, zip: null },
      { id: 7, number: '7', street: e, zip: 15204 },
    ];
    const { fake, asked } = serverFor(parcels);
    const summary = await runSample(pittsburgh, 7, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(asked).toEqual([`1 ${a}, PA 15201`]);
    expect(summary.selected).toBe(1);
    expect(summary.unresolved).toBe(6);
  });

  it('stops with bad-range and makes no lookup when the range reply is unusable', async () => {
    const server = createCkanServer({
      leadResource: LEAD,
      leadRows: [],
      address: { resource: ADDRESSES, rows: [], leadKey: 'parcel_id', key: 'PARID' },
    });
    const empty = createFakeFetch(server.route);
    await expect(runSample(pittsburgh, 1, { fetch: empty.fetch })).rejects.toMatchObject({ kind: 'bad-range' });
    expect(server.kinds).toEqual(['range']);
  });
});

describe('sample summary table', () => {
  it('prints unresolved only above 0', () => {
    const counts = Object.fromEntries(SAMPLE_STATES.map((s) => [s, 0])) as Record<(typeof SAMPLE_STATES)[number], number>;
    expect(formatSummary(5, counts, 3)).not.toContain('unresolved');
    expect(formatSummary(5, counts, 3, 0)).not.toContain('unresolved');
    const lines = formatSummary(5, counts, 3, 2).split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[8]).toBe('unresolved: 2');
    expect(lines[9]).toBe('median ms per lookup: 3');
  });

  it('has seven state rows and a median rounded to a whole millisecond', async () => {
    const counts = Object.fromEntries(SAMPLE_STATES.map((s, i) => [s, i])) as Record<(typeof SAMPLE_STATES)[number], number>;
    const text = formatSummary(15, counts, 1.4);
    const lines = text.split('\n');

    expect(lines[0]).toBe('selected: 15');
    expect(lines.slice(1, 8)).toEqual(SAMPLE_STATES.map((s, i) => `${s}: ${i}`));
    expect(SAMPLE_STATES).toHaveLength(7);
    expect(lines[8]).toBe('median ms per lookup: 1');
    expect(lines).toHaveLength(9);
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
