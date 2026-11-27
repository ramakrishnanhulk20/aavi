// Does not cover failure replies, the live servers, or Detroit, whose fixtures live in the folder above.
// Replays each recorded city through a scripted fetch. Fixtures are read, never written.
// Class, date and totals are worked out from the recorded rows, then checked against the design.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { census } from '../src/census.js';
import { classify, classifyRecord, overallClass } from '../src/classify.js';
import { lookup } from '../src/lookup.js';
import { specFor } from '../src/specs.js';
import type { Answer, Class, SideRecord, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';

const ROOT = fileURLToPath(new URL('./fixtures/', import.meta.url));
const FETCH_TIME = new Date('2031-05-06T12:00:00Z');

interface Building {
  number: string;
  street: string;
  tail: string;
}

// Public buildings only. Number and street are joined at run time, as in the recorder.
const BUILDINGS: Record<string, Building> = {
  denver: { number: '10', street: 'W 14th Ave Pkwy', tail: 'Denver, CO 80204' },
  philadelphia: { number: '1400', street: 'John F Kennedy Blvd', tail: 'Philadelphia, PA 19107' },
  dallas: { number: '1500', street: 'Marilla St', tail: 'Dallas, TX 75201' },
  stlouis: { number: '1200', street: 'Market St', tail: 'St. Louis, MO 63103' },
  dc: { number: '2000', street: '14th St NW', tail: 'Washington, DC 20009' },
  akron: { number: '166', street: 'S High St', tail: 'Akron, OH 44308' },
};

interface Expected {
  class: Class;
  basis: 'record date' | 'layer last edited' | 'date not published';
  census: 'city class' | 'combined sides';
  layer: boolean;
}

// The classes and date bases the design names for each recorded building.
const DESIGN: Record<string, Expected> = {
  denver: { class: 'non-lead', basis: 'record date', census: 'city class', layer: false },
  philadelphia: { class: 'non-lead', basis: 'layer last edited', census: 'city class', layer: true },
  dallas: { class: 'unknown', basis: 'layer last edited', census: 'city class', layer: true },
  stlouis: { class: 'lead', basis: 'layer last edited', census: 'combined sides', layer: true },
  dc: { class: 'non-lead', basis: 'date not published', census: 'combined sides', layer: false },
  akron: { class: 'unknown', basis: 'layer last edited', census: 'combined sides', layer: true },
};

type Json = any;

// A missing file names the city and the kind of file, never a path.
function read(key: string, file: string, kind: string): Json {
  const path = `${ROOT}${key}/${file}`;
  if (!existsSync(path)) throw new Error(`fixture missing: ${key} ${kind}`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function candidateFiles(key: string): Json[] {
  const out: Json[] = [];
  for (let n = 1; existsSync(`${ROOT}${key}/geocode-candidate-${n}.json`); n++) {
    out.push(read(key, `geocode-candidate-${n}.json`, 'candidate geocode'));
  }
  return out;
}

function spec(key: string): SourceSpec {
  const found = specFor(key);
  if (found === undefined) throw new Error(`no spec: ${key}`);
  return found;
}

function replay(key: string) {
  const city = spec(key);
  const geocode = read(key, 'geocode.json', 'geocode');
  const candidates = read(key, 'feed-candidates.json', 'candidate rows');
  const groups = read(key, 'feed-census.json', 'census');
  const count = read(key, 'feed-count.json', 'count');
  const layer = DESIGN[key]?.layer ? read(key, 'layer.json', 'layer') : undefined;
  const geocodeByInput = new Map<string, Json>();
  for (const body of [geocode, ...candidateFiles(key)]) {
    const input = body.result.input.address.address as string;
    if (!geocodeByInput.has(input)) geocodeByInput.set(input, body);
  }
  // The visitor types the Geocoder's own line, which is the only text that goes on to the candidate request.
  geocodeByInput.set(matchedLine(key), geocode);
  const endpoint = new URL(city.endpoint);

  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const body = geocodeByInput.get(url.searchParams.get('address') ?? '');
      return body === undefined ? undefined : { json: body };
    }
    if (url.hostname !== endpoint.hostname) return undefined;
    if (url.pathname === endpoint.pathname) return layer === undefined ? undefined : { json: layer };
    if (url.pathname !== `${endpoint.pathname}/query`) return undefined;
    if (url.searchParams.has('returnCountOnly')) return { json: count };
    if (url.searchParams.has('groupByFieldsForStatistics')) return { json: groups };
    return { json: candidates };
  });
}

function matchedLine(key: string): string {
  return read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress as string;
}

function typed(key: string): string {
  return matchedLine(key);
}

// The rows the lookup keeps: those whose own geocode gives the one address the visitor got.
function keptRows(key: string): Json[] {
  const visitor = read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress as string;
  const byInput = new Map<string, string[]>();
  for (const body of candidateFiles(key)) {
    byInput.set(
      body.result.input.address.address,
      body.result.addressMatches.map((m: Json) => m.matchedAddress),
    );
  }
  const city = spec(key);
  const rows = (read(key, 'feed-candidates.json', 'candidate rows').features as Json[]).map((f) => f.attributes);
  return rows.filter((row) => {
    const input = `${row[city.addressField]}, ${city.locality.city}, ${city.locality.state} ${BUILDINGS[key]?.tail.slice(-5)}`;
    const matches = byInput.get(input);
    return matches?.length === 1 && matches[0] === visitor;
  });
}

function sideClass(side: Answer['utilitySide']): string {
  return side === 'not-published' ? side : side.class;
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

describe.each(Object.keys(DESIGN))('%s replay', (key) => {
  const design = DESIGN[key] as Expected;

  it('gives the recorded answer with the record source and its own date', async () => {
    const city = spec(key);
    const fake = replay(key);
    const result = await lookup(city, typed(key), { fetch: fake.fetch, now: () => FETCH_TIME });
    if (result.state !== 'answer') throw new Error(`${key}: got non-answer ${result.state}`);
    const answer: Answer = result;

    const kept = keptRows(key);
    const results = kept.map((row) => classifyRecord(row, city));
    const worked = overallClass(results.map((r) => r.overall));
    expect(worked).toBe(design.class);
    expect(answer.class).toBe(worked);
    if (key === 'akron') {
      expect([sideClass(answer.utilitySide), sideClass(answer.homeSide)]).toEqual(['non-lead', 'unknown']);
    }

    expect(answer.recordCount).toBe(kept.length);
    expect(answer.matchedAddress).toBe(read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress);
    expect(answer.sourceName).toBe(read(key, 'manifest.json', 'manifest').source);
    expect(answer.sourceUrl).toBe(city.publisherPage);

    if (design.basis === 'record date') {
      const field = (city.asOf as { field: string }).field;
      const picked = kept[results.findIndex((r) => r.overall === worked)];
      expect(answer.asOf).toEqual({ date: picked[field], basis: 'record date' });
    } else if (design.basis === 'layer last edited') {
      const edited = read(key, 'layer.json', 'layer').editingInfo.dataLastEditDate as number;
      expect(answer.asOf).toEqual({ date: dayOf(edited), basis: 'layer last edited' });
    } else {
      expect(answer.asOf).toBe('date not published');
    }
    expect(JSON.stringify(answer)).not.toContain(FETCH_TIME.toISOString().slice(0, 10));
  });

  it('counts the recorded census by its basis', async () => {
    const city = spec(key);
    const fake = replay(key);
    const result = await census(city, { fetch: fake.fetch, now: () => FETCH_TIME });
    const rows = (read(key, 'feed-census.json', 'census').features as Json[]).map((f) => f.attributes);

    const worked: Record<Class, number> = { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 };
    let total = 0;
    for (const row of rows) {
      const overall = city.wholeLine
        ? classify(row[city.wholeLine.field], city.wholeLine.classMap)
        : classifyRecord(row, city).overall;
      worked[overall] += row.n;
      total += row.n;
    }

    expect(result.basis).toBe(design.census);
    expect(result.total).toBe(total);
    expect(result.counts).toEqual(worked);
    expect(total).toBe(read(key, 'feed-count.json', 'count').count);
  });
});

// New York State is a Socrata source. Its fixtures are bare arrays with counts as text, so it
// has its own router and is not part of the ArcGIS table above.
describe('nys replay', () => {
  const key = 'nys';
  const typedNys = ['65', 'Niagara', 'Sq,', 'Buffalo,', 'NY', '14202'].join(' ');
  const wrongStreet = ['Niagara', 'Falls', 'Blvd'].join(' ');

  function replayNys() {
    const city = spec(key);
    const geocode = read(key, 'geocode.json', 'geocode');
    const candidates = read(key, 'feed-candidates.json', 'candidate rows');
    const groups = read(key, 'feed-census.json', 'census');
    const count = read(key, 'feed-count.json', 'count');
    const layer = read(key, 'layer.json', 'layer');
    const geocodeByInput = new Map<string, Json>();
    for (const body of [geocode, ...candidateFiles(key)]) {
      const input = body.result.input.address.address as string;
      if (!geocodeByInput.has(input)) geocodeByInput.set(input, body);
    }
    const endpoint = new URL(city.endpoint);
    const id = endpoint.pathname.split('/').pop()?.replace(/\.json$/, '');
    return createFakeFetch((url): Scripted | undefined => {
      if (url.hostname === 'geocoding.geo.census.gov') {
        const body = geocodeByInput.get(url.searchParams.get('address') ?? '');
        return body === undefined ? undefined : { json: body };
      }
      if (url.hostname !== endpoint.hostname) return undefined;
      if (url.pathname === `/api/views/${id}.json`) return { json: layer };
      if (url.pathname !== endpoint.pathname) return undefined;
      const select = url.searchParams.get('$select') ?? '';
      if (url.searchParams.has('$group')) return { json: groups };
      if (select.startsWith('count(*)')) return { json: count };
      return { json: candidates };
    });
  }

  it('gives the recorded unknown answer with the dataset date', async () => {
    const city = spec(key);
    const fake = replayNys();
    const result = await lookup(city, typedNys, { fetch: fake.fetch, now: () => FETCH_TIME });
    if (result.state !== 'answer') throw new Error(`${key}: got non-answer ${result.state}`);

    const row = (read(key, 'feed-candidates.json', 'candidate rows') as Json[])[0];
    expect(row.current_public_side_sl).toBe('Unknown');
    expect(row.customer_sl_material).toBe('Unknown');
    expect(result.class).toBe('unknown');
    expect(result.utilitySide).toEqual(expect.objectContaining({ class: 'unknown' }));
    expect((result.utilitySide as SideRecord).parts.map((p) => p.raw)).toContain('Unknown');
    expect(result.homeSide).toEqual(expect.objectContaining({ class: 'unknown' }));
    expect((result.homeSide as SideRecord).parts.map((p) => p.raw)).toContain('Unknown');
    expect(result.recordCount).toBe(1);
    expect(result.asOf).toEqual({ date: '2026-10-06', basis: 'dataset last updated' });
    expect(result.matchedAddress).toBe(read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress);
    expect(JSON.stringify(result)).not.toContain(FETCH_TIME.toISOString().slice(0, 10));
  });

  it('puts the ZIP in the filter and never asks for the other street', async () => {
    const fake = replayNys();
    await lookup(spec(key), typedNys, { fetch: fake.fetch, now: () => FETCH_TIME });
    const filters = fake.urls
      .map((u) => new URL(u))
      .filter((u) => u.hostname === 'health.data.ny.gov' && u.searchParams.has('$where'))
      .map((u) => u.searchParams.get('$where'));
    expect(filters).toHaveLength(1);
    expect(filters[0]).toContain("zip_code = '14202'");
    expect(fake.urls.every((u) => !u.toLowerCase().includes(wrongStreet.toLowerCase().replace(/ /g, '%20')))).toBe(true);
    expect(fake.urls.every((u) => !decodeURIComponent(u.replace(/\+/g, ' ')).toLowerCase().includes(wrongStreet.toLowerCase()))).toBe(true);
    expect(fake.urls.every((u) => new URL(u).protocol === 'https:')).toBe(true);
  });

  it('counts the recorded census by city class', async () => {
    const city = spec(key);
    const fake = replayNys();
    const result = await census(city, { fetch: fake.fetch, now: () => FETCH_TIME });
    const rows = read(key, 'feed-census.json', 'census') as Json[];
    const wholeLine = city.wholeLine as NonNullable<SourceSpec['wholeLine']>;

    const worked: Record<Class, number> = { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 };
    let total = 0;
    for (const row of rows) {
      worked[classify(row[wholeLine.field], wholeLine.classMap)] += Number(row.n);
      total += Number(row.n);
    }

    expect(result.basis).toBe('city class');
    expect(result.total).toBe(5_863_097);
    expect(total).toBe(5_863_097);
    expect(result.counts).toEqual(worked);
    expect(Number(read(key, 'feed-count.json', 'count')[0].n)).toBe(total);
    expect(fake.urls.every((u) => new URL(u).hostname === 'health.data.ny.gov')).toBe(true);
  });

  it('has every file its manifest lists', () => {
    const manifest = read(key, 'manifest.json', 'manifest');
    for (const file of manifest.files as string[]) expect(existsSync(`${ROOT}${key}/${file}`)).toBe(true);
  });
});

describe('fixture loading', () => {
  it('names the city and the kind of a missing file', () => {
    expect(() => read('nowhere', 'layer.json', 'layer')).toThrow('fixture missing: nowhere layer');
  });

  it('has every file its manifest lists', () => {
    for (const key of Object.keys(DESIGN)) {
      const manifest = read(key, 'manifest.json', 'manifest');
      for (const file of manifest.files as string[]) expect(existsSync(`${ROOT}${key}/${file}`)).toBe(true);
    }
  });
});

// Pittsburgh is a CKAN source. Its SQL arrives in one `sql` parameter and its layer file is
// the flat three-key reduction, so the reply is wrapped in the CKAN envelope here.
describe('pittsburgh replay', () => {
  const key = 'pittsburgh';
  const typedPgh = ['414', 'Grant', 'St,', 'Pittsburgh,', 'PA', '15219'].join(' ');
  const host = 'data.wprdc.org';

  function replayPgh() {
    const city = spec(key);
    const geocode = read(key, 'geocode.json', 'geocode');
    const candidates = read(key, 'feed-candidates.json', 'candidate rows');
    const groups = read(key, 'feed-census.json', 'census');
    const count = read(key, 'feed-count.json', 'count');
    const layer = read(key, 'layer.json', 'layer');
    const geocodeByInput = new Map<string, Json>();
    for (const body of [geocode, ...candidateFiles(key)]) {
      const input = body.result.input.address.address as string;
      if (!geocodeByInput.has(input)) geocodeByInput.set(input, body);
    }
    const endpoint = new URL(city.endpoint);
    return createFakeFetch((url): Scripted | undefined => {
      if (url.hostname === 'geocoding.geo.census.gov') {
        const body = geocodeByInput.get(url.searchParams.get('address') ?? '');
        return body === undefined ? undefined : { json: body };
      }
      if (url.hostname !== host) return undefined;
      if (url.pathname === '/api/3/action/resource_show') {
        return url.searchParams.get('id') === city.resource ? { json: { success: true, result: layer } } : undefined;
      }
      if (url.pathname !== endpoint.pathname) return undefined;
      const sql = url.searchParams.get('sql') ?? '';
      if (sql.includes('GROUP BY')) return { json: groups };
      if (sql.includes('count(*)')) return { json: count };
      return { json: candidates };
    });
  }

  it('gives the recorded unknown answer with the dataset date', async () => {
    const city = spec(key);
    const fake = replayPgh();
    const result = await lookup(city, typedPgh, { fetch: fake.fetch, now: () => FETCH_TIME });
    if (result.state !== 'answer') throw new Error(`${key}: got non-answer ${result.state}`);

    const rows = read(key, 'feed-candidates.json', 'candidate rows').result.records as Json[];
    expect(overallClass(rows.map((row) => classifyRecord(row, city).overall))).toBe('unknown');
    expect(result.class).toBe('unknown');
    expect(result.recordCount).toBe(2);
    expect(result.asOf).toEqual({ date: '2025-09-23', basis: 'dataset last updated' });
    expect(result.matchedAddress).toBe(read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress);
    expect(result.sourceName).toBe(read(key, 'manifest.json', 'manifest').source);
    expect(result.sourceUrl).toBe(city.publisherPage);
    expect(JSON.stringify(result)).not.toContain(FETCH_TIME.toISOString().slice(0, 10));
    expect(fake.urls.every((u) => new URL(u).protocol === 'https:')).toBe(true);
  });

  it('puts the ZIP in the filter and never asks for a row in another ZIP', async () => {
    const fake = replayPgh();
    await lookup(spec(key), typedPgh, { fetch: fake.fetch, now: () => FETCH_TIME });
    const urls = fake.urls.map((u) => new URL(u));

    const filters = urls
      .filter((u) => u.hostname === host && (u.searchParams.get('sql') ?? '').includes('WHERE'))
      .map((u) => u.searchParams.get('sql') as string);
    expect(filters).toHaveLength(1);
    expect(filters[0]).toContain(`a."PROPERTYZIP" = '15219'`);

    // The church row sits in a different ZIP. Only 15219 may reach the Geocoder.
    const geocoded = urls
      .filter((u) => u.hostname === 'geocoding.geo.census.gov')
      .map((u) => u.searchParams.get('address') ?? '');
    expect(geocoded.length).toBeGreaterThan(0);
    expect(geocoded.every((a) => a.endsWith('15219'))).toBe(true);
  });

  it('counts the recorded census by combined sides', async () => {
    const city = spec(key);
    const fake = replayPgh();
    const result = await census(city, { fetch: fake.fetch, now: () => FETCH_TIME });
    const rows = read(key, 'feed-census.json', 'census').result.records as Json[];

    const worked: Record<Class, number> = { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 };
    let total = 0;
    for (const row of rows) {
      worked[classifyRecord(row, city).overall] += row.n;
      total += row.n;
    }

    expect(result.basis).toBe('combined sides');
    expect(result.total).toBe(582_184);
    expect(total).toBe(582_184);
    expect(result.counts).toEqual(worked);
    expect(read(key, 'feed-count.json', 'count').result.records[0].n).toBe(582_184);
    expect(fake.urls.every((u) => ['data.wprdc.org'].includes(new URL(u).hostname))).toBe(true);
  });

  it('has every file its manifest lists', () => {
    const manifest = read(key, 'manifest.json', 'manifest');
    for (const file of manifest.files as string[]) expect(existsSync(`${ROOT}${key}/${file}`)).toBe(true);
  });

  it('names the key and the kind of a missing file', () => {
    expect(() => read(key, 'absent.json', 'layer')).toThrow('fixture missing: pittsburgh layer');
  });
});
