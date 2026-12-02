// Does not cover failure replies, the live servers, or Detroit, whose fixtures live in the folder above.
// Replays every other registered city through a scripted fetch. Fixtures are read, never written.
// Class, date and totals are worked out from the recorded rows. The few pinned facts below
// are checked on top, only for the cities that have an entry.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rowAddress } from '../src/address.js';
import { census } from '../src/census.js';
import { classify, classifyRecord, overallClass } from '../src/classify.js';
import { rowQuery } from '../src/confirm.js';
import { lookup } from '../src/lookup.js';
import { detroitSpec, specs } from '../src/specs.js';
import type { Answer, Class, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';

const ROOT = fileURLToPath(new URL('./fixtures/', import.meta.url));
const FETCH_TIME = new Date('2031-05-06T12:00:00Z');

// Detroit's fixtures sit in the top folder under other names and are used by other tests.
const REPLAYED: SourceSpec[] = [...specs.values()].filter((s) => s !== detroitSpec);

interface Pinned {
  class: Class;
  recordCount?: number;
  asOfDate?: string;
  total?: number;
  sides?: [string, string];
}

// Facts the design and the recorded rows state for known cities. A city with no entry is
// checked against values worked out from its own fixtures only.
const PINNED: Record<string, Pinned> = {
  denver: { class: 'non-lead' },
  philadelphia: { class: 'non-lead' },
  dallas: { class: 'unknown' },
  stlouis: { class: 'lead' },
  dc: { class: 'non-lead' },
  akron: { class: 'unknown', sides: ['non-lead', 'unknown'] },
  nys: { class: 'unknown', recordCount: 1, asOfDate: '2026-10-06', total: 5_863_097 },
  pittsburgh: { class: 'unknown', recordCount: 2, asOfDate: '2025-09-23', total: 582_184 },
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

// The three dialects shape a reply differently: ArcGIS wraps rows in features, Socrata sends a bare array, CKAN wraps them in result.records.
function rowsOf(city: SourceSpec, body: Json): Json[] {
  if (city.dialect === 'arcgis') return (body.features as Json[]).map((f) => f.attributes);
  if (city.dialect === 'socrata') return body as Json[];
  return body.result.records as Json[];
}

function countOf(city: SourceSpec, body: Json): number {
  return city.dialect === 'arcgis' ? (body.count as number) : Number(rowsOf(city, body)[0].n);
}

function zipOf(city: SourceSpec): string {
  return city.testBuilding.tail.slice(-5);
}

function matchedLine(key: string): string {
  return read(key, 'geocode.json', 'geocode').result.addressMatches[0].matchedAddress as string;
}

function replay(city: SourceSpec) {
  const key = city.key;
  const geocode = read(key, 'geocode.json', 'geocode');
  const candidates = read(key, 'feed-candidates.json', 'candidate rows');
  const groups = read(key, 'feed-census.json', 'census');
  const count = read(key, 'feed-count.json', 'count');
  const layer = existsSync(`${ROOT}${key}/layer.json`) ? read(key, 'layer.json', 'layer') : undefined;
  const geocodeByInput = new Map<string, Json>();
  for (const body of [geocode, ...candidateFiles(key)]) {
    const input = body.result.input.address.address as string;
    if (!geocodeByInput.has(input)) geocodeByInput.set(input, body);
  }
  // The visitor types the Geocoder's own line, which is the only text that goes on to the candidate request.
  geocodeByInput.set(matchedLine(key), geocode);
  const endpoint = new URL(city.endpoint);
  const id = endpoint.pathname.split('/').pop()?.replace(/\.json$/, '');

  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const body = geocodeByInput.get(url.searchParams.get('address') ?? '');
      return body === undefined ? undefined : { json: body };
    }
    if (url.hostname !== endpoint.hostname) return undefined;
    if (city.dialect === 'ckan') {
      if (url.pathname === '/api/3/action/resource_show') {
        return url.searchParams.get('id') === city.resource && layer !== undefined
          ? { json: { success: true, result: layer } }
          : undefined;
      }
      if (url.pathname !== endpoint.pathname) return undefined;
      const sql = url.searchParams.get('sql') ?? '';
      if (sql.includes('GROUP BY')) return { json: groups };
      if (sql.includes('count(*)')) return { json: count };
      return { json: candidates };
    }
    if (city.dialect === 'socrata') {
      if (url.pathname === `/api/views/${id}.json`) return layer === undefined ? undefined : { json: layer };
      if (url.pathname !== endpoint.pathname) return undefined;
      const select = url.searchParams.get('$select') ?? '';
      if (url.searchParams.has('$group')) return { json: groups };
      if (select.startsWith('count(*)')) return { json: count };
      return { json: candidates };
    }
    if (url.pathname === endpoint.pathname) return layer === undefined ? undefined : { json: layer };
    if (url.pathname !== `${endpoint.pathname}/query`) return undefined;
    if (url.searchParams.has('returnCountOnly')) return { json: count };
    if (url.searchParams.has('groupByFieldsForStatistics')) return { json: groups };
    return { json: candidates };
  });
}

// The rows the lookup keeps: those whose own geocode gives the one address the visitor got.
function keptRows(city: SourceSpec): Json[] {
  const key = city.key;
  const visitor = matchedLine(key);
  const byInput = new Map<string, string[]>();
  for (const body of candidateFiles(key)) {
    byInput.set(
      body.result.input.address.address,
      body.result.addressMatches.map((m: Json) => m.matchedAddress),
    );
  }
  return rowsOf(city, read(key, 'feed-candidates.json', 'candidate rows')).filter((row) => {
    const address = rowAddress(city, row);
    if (address === null) return false;
    const matches = byInput.get(rowQuery(city, address, zipOf(city)));
    return matches?.length === 1 && matches[0] === visitor;
  });
}

function sideClass(side: Answer['utilitySide']): string {
  // A raise-only side has no class of its own, and no pinned city expects one.
  return side === 'not-published' ? side : (side.class ?? 'no class');
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function tally(city: SourceSpec, rows: Json[]): { worked: Record<Class, number>; total: number } {
  const worked: Record<Class, number> = { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 0 };
  let total = 0;
  for (const row of rows) {
    const overall = city.wholeLine
      ? classify(row[city.wholeLine.field], city.wholeLine.classMap)
      : classifyRecord(row, city).overall;
    const n = Number(row.n);
    worked[overall] += n;
    total += n;
  }
  return { worked, total };
}

describe('registry fixtures', () => {
  it('replays at least one city', () => {
    expect(REPLAYED.length).toBeGreaterThan(0);
  });
});

describe.each(REPLAYED.map((city) => [city.key, city] as const))('%s replay', (key, city) => {
  it('has a fixture folder and every file its manifest lists', () => {
    expect(existsSync(`${ROOT}${key}`)).toBe(true);
    const manifest = read(key, 'manifest.json', 'manifest');
    expect(manifest.key).toBe(key);
    for (const file of manifest.files as string[]) expect(existsSync(`${ROOT}${key}/${file}`)).toBe(true);
  });

  it('was recorded from the building named in its spec', () => {
    const building = city.testBuilding;
    const typedLine = `${building.number} ${building.typedStreet}, ${building.tail}`;
    const input = read(key, 'geocode.json', 'geocode').result.input.address.address as string;
    expect(input.replace(/\s+/g, ' ').toLowerCase()).toBe(typedLine.replace(/\s+/g, ' ').toLowerCase());
  });

  it('gives the recorded answer with the record source and its own date', async () => {
    const fake = replay(city);
    const result = await lookup(city, matchedLine(key), { fetch: fake.fetch, now: () => FETCH_TIME });
    if (result.state !== 'answer') throw new Error(`${key}: got non-answer ${result.state}`);
    const answer: Answer = result;

    const kept = keptRows(city);
    const results = kept.map((row) => classifyRecord(row, city));
    const worked = overallClass(results.map((r) => r.overall));
    expect(answer.class).toBe(worked);
    expect(answer.recordCount).toBe(kept.length);
    expect(answer.matchedAddress).toBe(matchedLine(key));
    expect(answer.sourceName).toBe(read(key, 'manifest.json', 'manifest').source);
    expect(answer.sourceUrl).toBe(city.publisherPage);

    if (city.asOf.kind === 'row-field') {
      const picked = kept[results.findIndex((r) => r.overall === worked)];
      expect(answer.asOf).toEqual({ date: picked[city.asOf.field], basis: 'record date' });
    } else if (city.asOf.kind === 'none') {
      expect(answer.asOf).toBe('date not published');
    } else {
      const layer = read(key, 'layer.json', 'layer');
      if (city.dialect === 'arcgis') {
        expect(answer.asOf).toEqual({ date: dayOf(layer.editingInfo.dataLastEditDate), basis: 'layer last edited' });
      } else if (city.dialect === 'socrata') {
        expect(answer.asOf).toEqual({ date: dayOf(layer.rowsUpdatedAt * 1000), basis: 'dataset last updated' });
      } else {
        expect(answer.asOf).toEqual({ date: String(layer.last_modified).slice(0, 10), basis: 'dataset last updated' });
      }
    }
    expect(JSON.stringify(answer)).not.toContain(FETCH_TIME.toISOString().slice(0, 10));
    expect(fake.urls.every((u) => new URL(u).protocol === 'https:')).toBe(true);

    const pinned = PINNED[key];
    if (pinned !== undefined) {
      expect(worked).toBe(pinned.class);
      if (pinned.recordCount !== undefined) expect(answer.recordCount).toBe(pinned.recordCount);
      if (pinned.asOfDate !== undefined) expect(answer.asOf).toMatchObject({ date: pinned.asOfDate });
      if (pinned.sides !== undefined) expect([sideClass(answer.utilitySide), sideClass(answer.homeSide)]).toEqual(pinned.sides);
    }
  });

  it('counts the recorded census by its basis', async () => {
    const fake = replay(city);
    const result = await census(city, { fetch: fake.fetch, now: () => FETCH_TIME });
    const { worked, total } = tally(city, rowsOf(city, read(key, 'feed-census.json', 'census')));

    expect(result.basis).toBe(city.wholeLine ? 'city class' : 'combined sides');
    expect(result.total).toBe(total);
    expect(result.counts).toEqual(worked);
    expect(total).toBe(countOf(city, read(key, 'feed-count.json', 'count')));
    const pinned = PINNED[key]?.total;
    if (pinned !== undefined) expect(result.total).toBe(pinned);
    const host = new URL(city.endpoint).hostname;
    expect(fake.urls.every((u) => new URL(u).hostname === host)).toBe(true);
  });

  it('puts the ZIP in the candidate filter and geocodes only rows in that ZIP', async () => {
    const fake = replay(city);
    await lookup(city, matchedLine(key), { fetch: fake.fetch, now: () => FETCH_TIME });
    const urls = fake.urls.map((u) => new URL(u));
    const host = new URL(city.endpoint).hostname;
    const zip = zipOf(city);

    // Not every city filters by ZIP in the query. Those that name a zip field must send it.
    if (city.zipField !== undefined) {
      const filters = urls
        .filter((u) => u.hostname === host)
        .map((u) => decodeURIComponent(u.search.replace(/\+/g, ' ')))
        .filter((s) => s.includes(city.zipField as string) && s.includes(`'${zip}'`));
      expect(filters.length).toBeGreaterThan(0);
    }
    const geocoded = urls
      .filter((u) => u.hostname === 'geocoding.geo.census.gov')
      .map((u) => u.searchParams.get('address') ?? '');
    expect(geocoded.length).toBeGreaterThan(0);
    expect(geocoded.every((a) => a.endsWith(zip))).toBe(true);
  });
});

describe('fixture loading', () => {
  it('names the city and the kind of a missing file', () => {
    expect(() => read('nowhere', 'layer.json', 'layer')).toThrow('fixture missing: nowhere layer');
  });
});
