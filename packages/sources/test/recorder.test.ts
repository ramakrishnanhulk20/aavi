// Does not cover the building check on bad replies, which recorder.property.test.ts covers.
// Does not touch the network: the transport is scripted, and the real recorder is never run.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, recordFixtures } from '../scripts/record-fixtures.js';
import { resolveSource } from '../scripts/resolveSource.js';
import { createCkanServer } from './helpers/ckanServer.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { FakeFetch, Scripted } from './helpers/fakeFetch.js';

interface Place {
  matched: string;
  streetName: string;
  preDirection: string;
  city: string;
  zip: string;
  row: string;
}

// Public buildings only. The number and street are joined here, so no file holds a home.
const PLACES: Record<string, Place> = {
  denver: { matched: '10 W 14TH AVE PKWY', streetName: '14TH AVE PKWY', preDirection: 'W', city: 'DENVER', zip: '80204', row: '10 W 14TH AVE PKWY' },
  philadelphia: { matched: '1400 JOHN F KENNEDY BLVD', streetName: 'JOHN F KENNEDY', preDirection: '', city: 'PHILADELPHIA', zip: '19107', row: '1400 JOHN F KENNEDY BLVD' },
  akron: { matched: '166 S HIGH ST', streetName: 'HIGH', preDirection: 'S', city: 'AKRON', zip: '44308', row: '166 S HIGH ST' },
  dc: { matched: '2000 14TH ST NW', streetName: '14TH', preDirection: '', city: 'WASHINGTON', zip: '20009', row: '2000 14TH ST NW' },
};

const NOW = new Date('2026-03-04T12:00:00Z');
const FIXTURES = new URL('./fixtures/', import.meta.url);

function geocodeBody(place: Place): unknown {
  return {
    result: {
      addressMatches: [
        {
          matchedAddress: `${place.matched}, ${place.city}, XX, ${place.zip}`,
          addressComponents: {
            zip: place.zip,
            streetName: place.streetName,
            preType: '',
            city: place.city,
            preDirection: place.preDirection,
            preQualifier: '',
          },
        },
      ],
    },
  };
}

function scriptFor(key: string): FakeFetch {
  const spec = resolveSource(key);
  if (spec === 'unknown-source') throw new Error('test setup: unknown key');
  const place = PLACES[key] as Place;
  const base = new URL(spec.endpoint).pathname;
  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') return { json: geocodeBody(place) };
    if (url.pathname === base) return { json: { editingInfo: { dataLastEditDate: 1_700_000_000_000 } } };
    if (url.pathname !== `${base}/query`) return undefined;
    const q = url.searchParams;
    if (q.has('returnCountOnly')) return { json: { count: 7 } };
    if (q.has('groupByFieldsForStatistics')) return { json: { features: [{ attributes: { n: 7 } }] } };
    const attributes: Record<string, unknown> = { OBJECTID: 1, [spec.addressField]: place.row };
    if (spec.cityField !== undefined) attributes[spec.cityField] = place.city;
    return { json: { features: [{ attributes }] } };
  });
}

function hashTree(dir: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    out[name] = createHash('sha256').update(readFileSync(new URL(name, dir))).digest('hex');
  }
  return out;
}

// Every file under the fixtures folder, keyed by its path below it.
function hashAll(dir: URL, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      Object.assign(out, hashAll(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`));
    } else if (entry.isFile()) {
      out[`${prefix}${entry.name}`] = createHash('sha256').update(readFileSync(new URL(entry.name, dir))).digest('hex');
    }
  }
  return out;
}

const CORE = ['geocode.json', 'feed-candidates.json', 'geocode-candidate-1.json', 'feed-census.json', 'feed-count.json'];

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'record-test-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('recordFixtures', () => {
  it.each([
    ['denver', false],
    ['dc', false],
    ['philadelphia', true],
    ['akron', true],
  ])('writes the listed files and its own manifest for %s (layer.json: %s)', async (key, layer) => {
    const fake = scriptFor(key);
    const outDir = join(tmp, key);
    const result = await recordFixtures(key, fake.fetch, outDir, () => NOW);

    const expected = [...CORE, ...(layer ? ['layer.json'] : []), 'manifest.json'];
    expect(result).toEqual({ ok: true, files: expected });
    expect(readdirSync(outDir).sort()).toEqual([...expected].sort());
    expect(existsSync(join(outDir, 'layer.json'))).toBe(layer);

    const spec = resolveSource(key);
    if (spec === 'unknown-source') throw new Error('unreachable');
    const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest).toEqual({
      key,
      source: spec.name,
      recorded: '2026-03-04',
      files: expected.filter((name) => name !== 'manifest.json'),
    });
    expect(JSON.parse(readFileSync(join(outDir, 'geocode.json'), 'utf8'))).toEqual(geocodeBody(PLACES[key] as Place));
  });

  it('leaves the Detroit fixtures and the top-level manifest unchanged', async () => {
    const before = hashTree(FIXTURES);
    expect(Object.keys(before)).toContain('manifest.json');

    const fake = scriptFor('denver');
    await recordFixtures('denver', fake.fetch, join(tmp, 'denver'), () => NOW);
    const out = { out: () => undefined, err: () => undefined };
    await main(['akron'], out, { fetch: scriptFor('akron').fetch, now: () => NOW }, tmp);
    await main(['detroit'], out, { fetch: fake.fetch });

    expect(hashTree(FIXTURES)).toEqual(before);
  });

  it('records nys: every file, the reduced view (id, name, rowsUpdatedAt) as layer.json, and the row text sent to the Geocoder', async () => {
    const spec = resolveSource('nys');
    if (spec === 'unknown-source') throw new Error('test setup: unknown key');
    const dataset = new URL(spec.endpoint).pathname;
    const viewPath = '/api/views/j63k-4n92.json';
    const reduced = { id: 'j63k-4n92', name: 'Lead Service Line Inventory', rowsUpdatedAt: 1_700_000_000 };
    const view = {
      ...reduced,
      columns: [{ fieldName: 'street_address', cachedContents: { top: [{ item: 'column sample text' }] } }],
    };
    const rows = [
      { ':id': 'row-1', street_address: '65 Niagara Sq', zip_code: '14202' },
      { ':id': 'row-2', street_address: '65 Niagara Square', zip_code: '14202' },
      { ':id': 'row-3', street_address: '65 Niagara Sq', zip_code: '14203' },
    ];
    const geoBody = {
      result: {
        addressMatches: [
          {
            matchedAddress: '65 NIAGARA SQ, BUFFALO, NY, 14202',
            addressComponents: { zip: '14202', streetName: 'NIAGARA', preType: '', city: 'BUFFALO', preDirection: '', preQualifier: '' },
          },
        ],
      },
    };
    const fake = createFakeFetch((url): Scripted | undefined => {
      if (url.hostname === 'geocoding.geo.census.gov') return { json: geoBody };
      if (url.pathname === viewPath) return { json: view };
      if (url.pathname !== dataset) return undefined;
      const q = url.searchParams;
      if (q.has('$group')) return { json: [{ sl_category: 'Non-Lead', n: '3' }] };
      if (q.has('$where')) return { json: rows };
      return { json: [{ n: '3' }] };
    });

    const before = hashAll(FIXTURES);
    const outDir = join(tmp, 'nys');
    const result = await recordFixtures('nys', fake.fetch, outDir, () => NOW);

    const expected = [
      'geocode.json',
      'feed-candidates.json',
      'geocode-candidate-1.json',
      'geocode-candidate-2.json',
      'feed-census.json',
      'feed-count.json',
      'layer.json',
      'manifest.json',
    ];
    expect(result).toEqual({ ok: true, files: expected });
    expect(readdirSync(outDir).sort()).toEqual([...expected].sort());
    expect(JSON.parse(readFileSync(join(outDir, 'layer.json'), 'utf8'))).toEqual(reduced);
    expect(readFileSync(join(outDir, 'layer.json'), 'utf8')).not.toContain('column sample text');
    expect(JSON.parse(readFileSync(join(outDir, 'feed-candidates.json'), 'utf8'))).toEqual(rows);
    expect(JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'))).toEqual({
      key: 'nys',
      source: spec.name,
      recorded: '2026-03-04',
      files: expected.filter((name) => name !== 'manifest.json'),
    });

    const sent = fake.urls
      .map((raw) => new URL(raw))
      .filter((url) => url.hostname === 'geocoding.geo.census.gov')
      .map((url) => url.searchParams.get('address'));
    expect(sent).toEqual([
      '65 Niagara Sq, Buffalo, NY 14202',
      '65 Niagara Sq, NY 14202',
      '65 Niagara Square, NY 14202',
    ]);

    expect(hashAll(FIXTURES)).toEqual(before);
  });

  it('records pittsburgh: every file, a flat three-key layer.json, and the row text sent to the Geocoder', async () => {
    const spec = resolveSource('pittsburgh');
    if (spec === 'unknown-source' || spec.addressTable === undefined) throw new Error('test setup: unknown key');
    const lead = spec.resource as string;
    // Parts are joined here so no file holds a full address. The third row is in another ZIP.
    const house = ['4', '14'].join('');
    const street = ['GRANT', 'ST'].join(' ');
    const rows = [
      { PARID: 'P1', PROPERTYHOUSENUM: house, PROPERTYADDRESS: street, PROPERTYZIP: '15219' },
      { PARID: 'P2', PROPERTYHOUSENUM: house, PROPERTYADDRESS: street, PROPERTYZIP: '15219' },
      { PARID: 'P3', PROPERTYHOUSENUM: house, PROPERTYADDRESS: street, PROPERTYZIP: '15222' },
    ];
    const leadRows = rows.map((row, i) => ({
      _id: i + 1,
      parcel_id: row.PARID,
      public_status: 'NOT LEAD',
      private_status: 'UNKNOWN',
    }));
    const ckan = createCkanServer({
      leadResource: lead,
      leadRows,
      lastModified: '2026-02-01T08:30:00',
      address: { resource: spec.addressTable.resource, rows, leadKey: spec.addressTable.leadKey, key: spec.addressTable.key },
    });
    const geoBody = {
      result: {
        addressMatches: [
          {
            matchedAddress: `${house} ${street}, PITTSBURGH, PA, 15219`,
            addressComponents: { zip: '15219', streetName: 'GRANT', preType: '', city: 'PITTSBURGH', preDirection: '', preQualifier: '' },
          },
        ],
      },
    };
    const fake = createFakeFetch((url, call): Scripted | undefined => {
      if (url.hostname === 'geocoding.geo.census.gov') return { json: geoBody };
      return ckan.route(url, call);
    });

    const before = hashAll(FIXTURES);
    const outDir = join(tmp, 'pittsburgh');
    const result = await recordFixtures('pittsburgh', fake.fetch, outDir, () => NOW);

    const expected = [
      'geocode.json',
      'feed-candidates.json',
      'geocode-candidate-1.json',
      'geocode-candidate-2.json',
      'feed-census.json',
      'feed-count.json',
      'layer.json',
      'manifest.json',
    ];
    expect(result).toEqual({ ok: true, files: expected });
    expect(readdirSync(outDir).sort()).toEqual([...expected].sort());
    expect(JSON.parse(readFileSync(join(outDir, 'layer.json'), 'utf8'))).toEqual({
      id: lead,
      name: 'scripted',
      last_modified: '2026-02-01T08:30:00',
    });
    expect(JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'))).toEqual({
      key: 'pittsburgh',
      source: spec.name,
      recorded: '2026-03-04',
      files: expected.filter((name) => name !== 'manifest.json'),
    });

    const sent = fake.urls
      .map((raw) => new URL(raw))
      .filter((url) => url.hostname === 'geocoding.geo.census.gov')
      .map((url) => url.searchParams.get('address'));
    expect(sent.slice(1)).toEqual([`${house} ${street}, PA 15219`, `${house} ${street}, PA 15219`]);

    expect(hashAll(FIXTURES)).toEqual(before);
  });

  it.each(['detroit', '', 'constructor', '__proto__', 'Denver', 'nowhere'])(
    'makes no request and writes nothing for the key %j',
    async (key) => {
      const fake = scriptFor('denver');
      const outDir = join(tmp, 'never');
      const result = await recordFixtures(key, fake.fetch, outDir, () => NOW);
      expect(result).toEqual({ ok: false, kind: 'unknown-source' });
      expect(fake.calls()).toBe(0);
      expect(existsSync(outDir)).toBe(false);
    },
  );
});

describe('main', () => {
  it('writes into a folder named for the key and lists each file', async () => {
    const lines: string[] = [];
    const code = await main(
      ['denver'],
      { out: (l) => lines.push(l), err: (l) => lines.push(`err ${l}`) },
      { fetch: scriptFor('denver').fetch, now: () => NOW },
      tmp,
    );
    expect(code).toBe(0);
    expect(lines).toEqual([...CORE, 'manifest.json'].map((n) => `wrote ${n}`));
    expect(existsSync(join(tmp, 'denver', 'manifest.json'))).toBe(true);
  });

  it.each([[[]], [['denver', 'akron']]])('prints the usage line for %j and makes no request', async (argv) => {
    const fake = scriptFor('denver');
    const errs: string[] = [];
    const code = await main(argv, { out: () => undefined, err: (l) => errs.push(l) }, { fetch: fake.fetch }, tmp);
    expect(code).toBe(2);
    expect(errs).toEqual(['usage: record-fixtures <source> [--geocode-only]']);
    expect(fake.calls()).toBe(0);
  });

  it.each(['detroit', '', 'constructor', '__proto__', 'DENVER'])(
    'refuses the key %j with one error line, no request, and no echo of the key',
    async (key) => {
      const fake = scriptFor('denver');
      const errs: string[] = [];
      const code = await main([key], { out: () => undefined, err: (l) => errs.push(l) }, { fetch: fake.fetch }, tmp);
      expect(code).toBe(1);
      expect(errs).toEqual(['error: unknown-source']);
      expect(fake.calls()).toBe(0);
      expect(readdirSync(tmp)).toEqual([]);
    },
  );
});
