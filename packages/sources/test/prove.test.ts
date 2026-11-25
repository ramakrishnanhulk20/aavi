// Does not cover the live servers, the building table itself, the entry-point check or the compiled script.
// Every source is replayed from recorded fixtures through the scripted fetch. A failure is made by changing one reply for one source.
// A milder classifier cannot come from a recorded reply, so the crosscheck's classifier is replaced for one source, as crosscheck.test.ts does.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';

const force = vi.hoisted(() => ({ milderFor: '' }));

vi.mock('../src/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/index.js')>();
  const classifyRecord: typeof real.classifyRecord = (row, spec) => {
    const record = real.classifyRecord(row, spec);
    const key = (spec as { key?: string }).key;
    return key !== undefined && key === force.milderFor ? { ...record, overall: 'non-lead' } : record;
  };
  return { ...real, classifyRecord };
});

const ROOT = fileURLToPath(new URL('./fixtures/', import.meta.url));
const KEYS = Array.from(specs.keys());
const USAGE = 'usage: npm run prove -w @aavi/sources';

type Json = any;

interface Names {
  geocode: string;
  candidates: string;
  census: string;
  count: string;
  layer: string;
  candidateGeocode: (n: number) => string;
  dir: string;
}

// Detroit's fixtures sit in the top folder under their own names. The others have one folder each.
function names(key: string): Names {
  if (key === 'detroit') {
    return {
      dir: ROOT,
      geocode: 'geocode-2-woodward.json',
      candidates: 'feed-candidates-2-woodward.json',
      census: 'feed-census.json',
      count: 'feed-count.json',
      layer: 'layer.json',
      candidateGeocode: (n) => `geocode-candidate-${n}-2-woodward.json`,
    };
  }
  return {
    dir: `${ROOT}${key}/`,
    geocode: 'geocode.json',
    candidates: 'feed-candidates.json',
    census: 'feed-census.json',
    count: 'feed-count.json',
    layer: 'layer.json',
    candidateGeocode: (n) => `geocode-candidate-${n}.json`,
  };
}

function read(key: string, file: string): Json {
  return JSON.parse(readFileSync(`${names(key).dir}${file}`, 'utf8'));
}

function spec(key: string): SourceSpec {
  const found = specs.get(key);
  if (found === undefined) throw new Error(`no spec: ${key}`);
  return found;
}

function normalized(address: string): string {
  return address.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

interface Recorded {
  geocodes: Map<string, Json>;
  handle: (url: URL, overrides: Overrides) => Scripted | undefined;
  owns: (url: URL) => boolean;
}

interface Overrides {
  /** The source whose geocode request fails. */
  geocodeFails?: string;
  /** The source whose count reply is one too high. */
  countPlusOne?: string;
}

function recorded(key: string): Recorded {
  const city = spec(key);
  const n = names(key);
  const candidates = read(key, n.candidates);
  const groups = read(key, n.census);
  const count = read(key, n.count);
  const layer = existsSync(`${n.dir}${n.layer}`) ? read(key, n.layer) : undefined;
  const geocodes = new Map<string, Json>();
  const files = [n.geocode];
  for (let i = 1; existsSync(`${n.dir}${n.candidateGeocode(i)}`); i++) files.push(n.candidateGeocode(i));
  for (const file of files) {
    const body = read(key, file);
    geocodes.set(normalized(body.result.input.address.address as string), body);
  }
  const endpoint = new URL(city.endpoint);

  const owns = (url: URL): boolean => {
    if (url.hostname !== endpoint.hostname) return false;
    if (city.dialect === 'ckan') return true;
    return url.pathname.startsWith(endpoint.pathname) || url.pathname === `/api/views/${endpoint.pathname.split('/').pop()?.replace(/\.json$/, '')}.json`;
  };

  const handle = (url: URL, overrides: Overrides): Scripted | undefined => {
    if (city.dialect === 'arcgis') {
      if (url.pathname === endpoint.pathname) return layer === undefined ? undefined : { json: layer };
      if (url.searchParams.has('returnCountOnly')) {
        return { json: overrides.countPlusOne === key ? { count: count.count + 1 } : count };
      }
      const grouped = url.searchParams.get('groupByFieldsForStatistics');
      if (grouped !== null) return { json: withFields(groups, grouped.split(',')) };
      return { json: candidates };
    }
    if (city.dialect === 'socrata') {
      if (url.pathname !== endpoint.pathname) return { json: layer };
      const select = url.searchParams.get('$select') ?? '';
      if (url.searchParams.has('$group')) return { json: groups };
      if (select.startsWith('count(*)')) return { json: count };
      return { json: candidates };
    }
    if (url.pathname === '/api/3/action/resource_show') return { json: { success: true, result: layer } };
    const sql = url.searchParams.get('sql') ?? '';
    if (sql.includes('GROUP BY')) return { json: groups };
    if (sql.includes('count(*)')) return { json: count };
    return { json: candidates };
  };

  return { geocodes, handle, owns };
}

// The recorded census groups by the class field only. The proof also asks for the side fields, so each requested field the record lacks reads null.
function withFields(groups: Json, fields: string[]): Json {
  return {
    ...groups,
    features: (groups.features as Json[]).map((f) => ({
      attributes: { ...Object.fromEntries(fields.map((name) => [name, null])), ...f.attributes },
    })),
  };
}

function replayAll(overrides: Overrides = {}) {
  const all = new Map(KEYS.map((key) => [key, recorded(key)]));
  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const input = normalized(url.searchParams.get('address') ?? '');
      for (const [key, source] of all) {
        const body = source.geocodes.get(input);
        if (body === undefined) continue;
        return overrides.geocodeFails === key ? { fault: 'server-error' } : { json: body };
      }
      return undefined;
    }
    for (const [key, source] of all) {
      if (source.owns(url)) return source.handle(url, overrides);
    }
    return undefined;
  });
}

function fakeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

function verdicts(out: string[]): string[] {
  return out.filter((l) => /^[a-z]+\t(pass|fail)$/.test(l));
}

function failLines(out: string[]): string[] {
  return out.filter((l) => /^[a-z]+\tfail/.test(l));
}

afterEach(() => {
  force.milderFor = '';
});

describe('prove main', () => {
  it('runs nine blocks in registry order and ends m3: pass when every source answers', async () => {
    const fake = replayAll();
    const { io, out, err } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(KEYS).toHaveLength(9);
    expect(out.filter((l) => l.startsWith('source\t'))).toEqual(KEYS.map((k) => `source\t${k}`));
    expect(verdicts(out)).toEqual(KEYS.map((k) => `${k}\tpass`));
    expect(failLines(out)).toEqual([]);
    expect(out.at(-1)).toBe('m3: pass');
    expect(err).toEqual([]);
    expect(code).toBe(0);
  });

  const CASES: Array<[string, string, string, Overrides, string]> = [
    ['a non-answer', 'dallas', 'non-answer', { geocodeFails: 'dallas' }, ''],
    ['a census total that differs from the count', 'philadelphia', 'census-mismatch', { countPlusOne: 'philadelphia' }, ''],
    ['a less-severe row', 'denver', 'less-severe', {}, 'denver'],
  ];

  it.each(CASES)('marks only the source with %s as fail and goes on to the rest', async (_name, key, kind, overrides, milder) => {
    force.milderFor = milder;
    const fake = replayAll(overrides);
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(verdicts(out)).toEqual(KEYS.map((k) => (k === key ? `${k}\tfail` : `${k}\tpass`)));
    expect(failLines(out).filter((l) => l.split('\t').length === 3)).toEqual([`${key}\tfail\t${kind}`]);
    // Every source after the failing one still ran its block.
    const after = KEYS.slice(KEYS.indexOf(key) + 1);
    for (const k of after) expect(out).toContain(`source\t${k}`);
    expect(out.at(-1)).toBe('m3: fail');
    expect(code).toBe(1);
  });

  it('puts no class in any failure line', async () => {
    force.milderFor = 'denver';
    const fake = replayAll({ geocodeFails: 'dallas', countPlusOne: 'philadelphia' });
    const { io, out } = fakeIo();
    await main([], io, { fetch: fake.fetch });

    const lines = failLines(out);
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const line of lines) expect(line).not.toMatch(/lead|unknown|galvanized/i);
    expect(out).toContain('dallas\tfail\tnon-answer');
  });

  it.each([['extra'], ['--help'], ['']])('prints usage, exits 2 and makes no call for argument %j', async (arg) => {
    const fake = replayAll();
    const { io, out, err } = fakeIo();
    const code = await main([arg], io, { fetch: fake.fetch });

    expect(err).toEqual([USAGE]);
    expect(out).toEqual([]);
    expect(code).toBe(2);
    expect(fake.calls()).toBe(0);
  });
});

