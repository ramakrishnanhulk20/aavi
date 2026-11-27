// Does not cover the live servers, the nine source blocks' own lines, a demo lookup that answers with the wrong class, or the compiled script.
// Every reply comes from recorded fixtures through the scripted fetch. The demo homes get in-memory replies made from the recorded Woodward ones, so nothing for them is written to a file.
// A failing source is made by changing one reply for one source. A failing demo block is made by failing one typed-address geocode.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEMO, buildingAddress } from '../scripts/buildings.js';
import { main } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';

const ROOT = fileURLToPath(new URL('./fixtures/', import.meta.url));
const KEYS = Array.from(specs.keys());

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

interface Overrides {
  geocodeFails?: string;
  countPlusOne?: string;
  demoGeocodeFails?: number;
}

function recorded(key: string) {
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

function withFields(groups: Json, fields: string[]): Json {
  return {
    ...groups,
    features: (groups.features as Json[]).map((f) => ({
      attributes: { ...Object.fromEntries(fields.map((name) => [name, null])), ...f.attributes },
    })),
  };
}

const CITY_CLASS: Record<string, string> = { lead: 'Lead', unknown: 'Lead Status Unknown' };

function rowAddressOf(entry: (typeof DEMO)[number]): string {
  const words = entry.typedStreet.toUpperCase().split(' ');
  const named = words.slice(0, -1);
  const direction = named.length > 1 ? (named[0] ?? '') : '';
  return `${entry.number} ${[direction, entry.word].filter((w) => w !== '').join(' ')}`;
}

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
    const rowAddress = rowAddressOf(entry);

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


const CLASS_TEXT: Record<string, string> = { lead: '"Lead"', unknown: '"Lead Status Unknown"' };

// The lines from the first demo label to the end of the run.
function demoBlock(out: string[]): string[] {
  return out.slice(out.findIndex((l) => l.startsWith('demo 1\t')));
}

function sourceLabels(out: string[]): string[] {
  return out.filter((l) => l.startsWith('source\t') && !l.startsWith('source\tdemo '));
}

// The answer lines for one demo entry, built from the entry's parts so no address is written as one literal.
function answerBlock(index: number): string[] {
  const entry = DEMO[index];
  if (entry === undefined) throw new Error(`no demo entry ${index + 1}`);
  const label = `demo ${index + 1}`;
  const zip = entry.tail.slice(-5);
  return [
    `${label}\tstate\tanswer`,
    `source\t${label}`,
    'name\tDetroit Water and Sewerage Department',
    `matched address\t${entry.number} ${entry.typedStreet.toUpperCase()}, DETROIT, MI, ${zip}`,
    `class\t${entry.expectedClass}`,
    `base class\t${entry.expectedClass}`,
    'record count\t1',
    'record date\tdate not published',
    `part\twhole line\tFEDERALCLASSIFICATION\t${CLASS_TEXT[entry.expectedClass]}\t${entry.expectedClass}`,
    'part\tutility side\tPUBLICMATERIAL\tnull\tunknown',
    'part\thome side\tPRIVATEMATERIAL\tnull\tunknown',
  ];
}

describe('prove demo block', () => {
  it('prints the exact demo lines for a passing run and ends m3: pass with exit code 0', async () => {
    const fake = replayAll();
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(demoBlock(out)).toEqual([...answerBlock(0), ...answerBlock(1), 'demo: pass', 'm3: pass']);
    expect(code).toBe(0);
  });

  it('prints the exact demo lines for a failing run and ends m3: fail with exit code 1', async () => {
    const fake = replayAll({ demoGeocodeFails: 1 });
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    const block = demoBlock(out);
    expect(block.slice(0, 2)).toEqual(['demo 1\tstate\tsource-unavailable', 'demo 1\tfail\tnon-answer']);
    expect(block.slice(2)).toEqual([...answerBlock(1), 'demo: fail', 'm3: fail']);
    expect(code).toBe(1);
  });

  it('runs the demo block after a failed source block and still ends m3: fail', async () => {
    const fake = replayAll({ geocodeFails: 'dallas' });
    const { io, out } = fakeIo();
    const code = await main([], io, { fetch: fake.fetch });

    expect(out).toContain('dallas\tfail\tnon-answer');
    expect(out).toContain('dallas\tfail');
    expect(demoBlock(out)).toEqual([...answerBlock(0), ...answerBlock(1), 'demo: pass', 'm3: fail']);
    expect(code).toBe(1);
  });

  it('runs all nine source blocks before the demo block', async () => {
    const fake = replayAll({ geocodeFails: 'dallas', demoGeocodeFails: 2 });
    const { io, out } = fakeIo();
    await main([], io, { fetch: fake.fetch });

    expect(KEYS).toHaveLength(9);
    expect(sourceLabels(out)).toEqual(KEYS.map((k) => `source\t${k}`).filter((l) => l !== 'source\tdallas'));
    for (const key of KEYS) expect(out).toContain(`${key}\t${key === 'dallas' ? 'fail' : 'pass'}`);
    const firstDemo = out.findIndex((l) => l.startsWith('demo 1\t'));
    const lastVerdict = Math.max(...KEYS.map((k) => out.lastIndexOf(`${k}\t${k === 'dallas' ? 'fail' : 'pass'}`)));
    expect(lastVerdict).toBeLessThan(firstDemo);
    expect(out.at(-2)).toBe('demo: fail');
    expect(out.at(-1)).toBe('m3: fail');
  });
});
