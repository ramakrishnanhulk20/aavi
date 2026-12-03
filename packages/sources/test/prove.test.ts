// Does not cover the live servers, the building table itself, the entry-point check or the compiled script.
// It does not check a demo lookup that answers with the wrong class: the scripted replies always carry the expected class.
// Every source is replayed from recorded fixtures through the scripted fetch. A failure is made by changing one reply for one source.
// A milder classifier cannot come from a recorded reply, so the crosscheck's classifier is replaced for one source, as crosscheck.test.ts does.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILDINGS, DEMO, buildingAddress } from '../scripts/buildings.js';
import { main } from '../scripts/prove.js';
import { sameLine } from '../src/address.js';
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
  /** The demo entry, counted from 1, whose typed-address geocode fails. */
  demoGeocodeFails?: number;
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
    // The proof types a confirmed line back as the Geocoder's own matchedAddress, which the recorded reply already answers.
    const matches = body.result.addressMatches as Json[];
    if (matches.length === 1 && typeof matches[0].matchedAddress === 'string') {
      const own = normalized(matches[0].matchedAddress);
      if (!geocodes.has(own)) geocodes.set(own, body);
    }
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

const CITY_CLASS: Record<string, string> = { lead: 'Lead', unknown: 'Lead Status Unknown' };

// The demo homes may be family homes, so no reply for them is ever recorded or written to a file.
// Their replies are made in memory from the recorded Woodward replies: only the address parts and the city's class text change.
function demoReplies() {
  const woodward = read('detroit', names('detroit').geocode);
  const header = read('detroit', names('detroit').candidates);
  const geocodes = new Map<string, Json>();
  const rows = new Map<string, Json>();
  DEMO.forEach((entry, index) => {
    const words = entry.typedStreet.toUpperCase().split(' ');
    const suffix = words.at(-1) ?? '';
    const named = words.slice(0, -1);
    const direction = named.length > 1 ? (named[0] ?? '') : '';
    const zip = entry.tail.slice(-5);
    const streetPart = [direction, entry.word].filter((w) => w !== '').join(' ');
    const rowAddress = `${entry.number} ${streetPart}`;

    const body = structuredClone(woodward);
    const match = body.result.addressMatches[0];
    match.matchedAddress = `${entry.number} ${entry.typedStreet.toUpperCase()}, DETROIT, MI, ${zip}`;
    match.addressComponents = {
      ...match.addressComponents,
      zip,
      streetName: entry.word,
      preDirection: direction,
      suffixType: suffix,
      fromAddress: entry.number,
      toAddress: entry.number,
    };
    // The lookup sends the typed address first, then each row's own address to confirm it.
    geocodes.set(normalized(buildingAddress(entry)), body);
    geocodes.set(normalized(`${rowAddress}, Detroit, MI ${zip}`), body);

    const cityClass = CITY_CLASS[entry.expectedClass];
    if (cityClass === undefined) throw new Error(`no city class for demo ${index + 1}`);
    rows.set(entry.word, {
      ...header,
      features: [
        {
          attributes: {
            OBJECTID: 900_000 + index,
            PROPERTYADDRESS: rowAddress,
            FEDERALCLASSIFICATION: cityClass,
            PUBLICMATERIAL: null,
            PRIVATEMATERIAL: null,
          },
        },
      ],
    });
  });
  return { geocodes, rows };
}

function isCandidateQuery(url: URL): boolean {
  return (
    url.hostname === new URL(spec('detroit').endpoint).hostname &&
    url.pathname.endsWith('/query') &&
    url.searchParams.has('outFields')
  );
}

function replayAll(overrides: Overrides = {}) {
  const all = new Map(KEYS.map((key) => [key, recorded(key)]));
  const demo = demoReplies();
  const failingDemo = overrides.demoGeocodeFails === undefined ? undefined : DEMO[overrides.demoGeocodeFails - 1];
  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const input = normalized(url.searchParams.get('address') ?? '');
      if (failingDemo !== undefined && input === normalized(buildingAddress(failingDemo))) return { fault: 'server-error' };
      const demoBody = demo.geocodes.get(input);
      if (demoBody !== undefined) return { json: demoBody };
      for (const [key, source] of all) {
        const body = source.geocodes.get(input);
        if (body === undefined) continue;
        return overrides.geocodeFails === key ? { fault: 'server-error' } : { json: body };
      }
      return undefined;
    }
    if (isCandidateQuery(url)) {
      const where = url.searchParams.get('where') ?? '';
      for (const [word, body] of demo.rows) if (where.includes(word)) return { json: body };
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
  it('runs one block per registered source in registry order and ends m3: pass when every source answers', async () => {
    const fake = replayAll();
    const { io, out, err } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    const demoLabels = DEMO.map((_, i) => `demo ${i + 1}`);
    expect(out.filter((l) => l.startsWith('source\t'))).toEqual([...KEYS, ...demoLabels].map((k) => `source\t${k}`));
    expect(verdicts(out)).toEqual(KEYS.map((k) => `${k}\tpass`));
    expect(failLines(out)).toEqual([]);
    // A source whose recorded Geocoder line differs from the typed building prints that line as confirmed, just before its block.
    const confirmed: string[] = [];
    for (const key of KEYS) {
      const building = BUILDINGS[key];
      if (building === undefined) throw new Error(`no building: ${key}`);
      const typed = buildingAddress(building);
      const matched = recorded(key).geocodes.get(normalized(typed))?.result.addressMatches[0].matchedAddress as string;
      if (sameLine(typed, matched)) continue;
      confirmed.push(`confirmed: ${JSON.stringify(matched)}`);
      expect(out[out.indexOf(`source\t${key}`) - 1]).toBe(`confirmed: ${JSON.stringify(matched)}`);
    }
    expect(confirmed.length).toBeGreaterThan(0);
    expect(out.filter((l) => l.startsWith('confirmed: '))).toEqual(confirmed);
    // The demo block comes after the nine verdicts and before the m3 line.
    const demoStart = out.indexOf('demo 1\tstate\tanswer');
    expect(demoStart).toBeGreaterThan(out.lastIndexOf(`${KEYS.at(-1)}\tpass`));
    DEMO.forEach((entry, i) => {
      expect(out).toContain(`demo ${i + 1}\tstate\tanswer`);
      const at = out.indexOf(`source\tdemo ${i + 1}`);
      expect(out.slice(at).find((l) => l.startsWith('class\t'))).toBe(`class\t${entry.expectedClass}`);
    });
    expect(out.filter((l) => l.startsWith('demo ') && l.includes('\tfail'))).toEqual([]);
    expect(out.at(-2)).toBe('demo: pass');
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

  it.each([[1], [2]])('ends m3: fail when only demo %i gives a non-answer', async (n) => {
    const fake = replayAll({ demoGeocodeFails: n });
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(verdicts(out)).toEqual(KEYS.map((k) => `${k}\tpass`));
    expect(out.filter((l) => l.startsWith('demo ') && l.includes('\tfail'))).toEqual([`demo ${n}\tfail\tnon-answer`]);
    expect(out.at(-2)).toBe('demo: fail');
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

