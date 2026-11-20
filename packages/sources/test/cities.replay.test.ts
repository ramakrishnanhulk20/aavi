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
import type { Answer, Class, SourceSpec } from '../src/types.js';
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

function typed(key: string): string {
  const b = BUILDINGS[key] as Building;
  return `${b.number} ${b.street}, ${b.tail}`;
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
