// Does not cover the live servers, the building table, the printed detail lines, the entry-point check or a failing demo lookup.
// Every source is replayed from recorded fixtures through the scripted fetch. A problem is made by changing one reply for one source.
// A milder classifier cannot come from a recorded reply, so the classifier is replaced for the chosen sources, as prove.test.ts does.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO, buildingAddress } from '../scripts/buildings.js';
import { main } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const force = vi.hoisted(() => ({ milderFor: new Set<string>() }));

vi.mock('../src/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/index.js')>();
  const classifyRecord: typeof real.classifyRecord = (row, spec) => {
    const record = real.classifyRecord(row, spec);
    const key = (spec as { key?: string }).key;
    return key !== undefined && force.milderFor.has(key) ? { ...record, overall: 'non-lead' } : record;
  };
  return { ...real, classifyRecord };
});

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

interface Problems {
  nonAnswer: boolean;
  mismatch: boolean;
  lessSevere: boolean;
  feedFailure: boolean;
}

type ProblemMap = Map<string, Problems>;

interface Recorded {
  geocodes: Map<string, Json>;
  handle: (url: URL, problems: ProblemMap) => Scripted | undefined;
  owns: (url: URL) => boolean;
}

function withFields(groups: Json, fields: string[]): Json {
  return {
    ...groups,
    features: (groups.features as Json[]).map((f) => ({
      attributes: { ...Object.fromEntries(fields.map((name) => [name, null])), ...f.attributes },
    })),
  };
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

  const handle = (url: URL, problems: ProblemMap): Scripted | undefined => {
    const mine = problems.get(key);
    const countReply = (): Scripted => {
      if (mine?.feedFailure) return { fault: 'server-error' };
      return { json: mine?.mismatch ? bump(count) : count };
    };
    if (city.dialect === 'arcgis') {
      if (url.pathname === endpoint.pathname) return layer === undefined ? undefined : { json: layer };
      if (url.searchParams.has('returnCountOnly')) return countReply();
      const grouped = url.searchParams.get('groupByFieldsForStatistics');
      if (grouped !== null) return { json: withFields(groups, grouped.split(',')) };
      return { json: candidates };
    }
    if (city.dialect === 'socrata') {
      if (url.pathname !== endpoint.pathname) return { json: layer };
      const select = url.searchParams.get('$select') ?? '';
      if (url.searchParams.has('$group')) return { json: groups };
      if (select.startsWith('count(*)')) return countReply();
      return { json: candidates };
    }
    if (url.pathname === '/api/3/action/resource_show') return { json: { success: true, result: layer } };
    const sql = url.searchParams.get('sql') ?? '';
    if (sql.includes('GROUP BY')) return { json: groups };
    if (sql.includes('count(*)')) return countReply();
    return { json: candidates };
  };

  return { geocodes, handle, owns };
}

// The count reply is one too high, so the census total no longer equals it.
// The count sits in a different place for each dialect, so the first count-like value found is raised.
function bump(count: Json): Json {
  if (Array.isArray(count)) return [{ ...count[0], n: String(Number(count[0].n) + 1) }];
  if (typeof count.count === 'number') return { ...count, count: count.count + 1 };
  const records = count.result.records as Array<{ n: number }>;
  return { ...count, result: { ...count.result, records: [{ n: records[0].n + 1 }] } };
}

const ALL = new Map(KEYS.map((key) => [key, recorded(key)]));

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

const DEMO_REPLIES = demoReplies();

function isCandidateQuery(url: URL): boolean {
  return (
    url.hostname === new URL(spec('detroit').endpoint).hostname &&
    url.pathname.endsWith('/query') &&
    url.searchParams.has('outFields')
  );
}

function replayAll(problems: ProblemMap) {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const input = normalized(url.searchParams.get('address') ?? '');
      const demoBody = DEMO_REPLIES.geocodes.get(input);
      if (demoBody !== undefined) return { json: demoBody };
      for (const [key, source] of ALL) {
        const body = source.geocodes.get(input);
        if (body === undefined) continue;
        return problems.get(key)?.nonAnswer ? { fault: 'server-error' } : { json: body };
      }
      return undefined;
    }
    if (isCandidateQuery(url)) {
      const where = url.searchParams.get('where') ?? '';
      for (const [word, body] of DEMO_REPLIES.rows) if (where.includes(word)) return { json: body };
    }
    for (const [key, source] of ALL) {
      if (source.owns(url)) return source.handle(url, problems);
    }
    return undefined;
  });
}

const problemsArb = fc.record({
  nonAnswer: fc.boolean(),
  mismatch: fc.boolean(),
  lessSevere: fc.boolean(),
  feedFailure: fc.boolean(),
});

const planArb = fc.array(problemsArb, { minLength: KEYS.length, maxLength: KEYS.length });

afterEach(() => {
  force.milderFor = new Set();
});

describe('Property 13: the proof marks a source failed exactly when its block has a problem', () => {
  /** Validates: Requirements 13.2-13.7, 15.13 */
  it('fails a source iff it has a problem, passes the others, and ends m3: pass only when none fail', async () => {
    await fc.assert(
      fc.asyncProperty(planArb, async (generated) => {
        let plan = generated;
        const problems: ProblemMap = new Map(KEYS.map((key, i) => [key, plan[i]]));
        // Only a source with a whole-line field compares rows to a base class, so only it can show a less-severe row.
        const hasBase = (key: string): boolean => spec(key).wholeLine !== undefined;
        plan = plan.map((p, i) => (hasBase(KEYS[i]) ? p : { ...p, lessSevere: false }));
        force.milderFor = new Set(KEYS.filter((key, i) => plan[i].lessSevere && hasBase(key)));
        const fake = replayAll(problems);
        const out: string[] = [];
        const code = await main([], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake.fetch });

        const expected = KEYS.map((key, i) => {
          const p = plan[i];
          return `${key}\t${p.nonAnswer || p.mismatch || p.lessSevere || p.feedFailure ? 'fail' : 'pass'}`;
        });
        const verdicts = out.filter((l) => /^[a-z]+\t(pass|fail)$/.test(l));
        expect(verdicts).toEqual(expected);

        // The demo replies never carry a problem, so the demo block passes on every plan and m3 follows the nine sources.
        expect(out.at(-2)).toBe('demo: pass');
        const anyFail = expected.some((v) => v.endsWith('\tfail'));
        expect(out.at(-1)).toBe(anyFail ? 'm3: fail' : 'm3: pass');
        expect(code).toBe(anyFail ? 1 : 0);
      }),
      // A random plan almost never has every source clean, so that plan is always run once.
      { numRuns: RUNS_HEAVY, examples: [[KEYS.map(() => ({ nonAnswer: false, mismatch: false, lessSevere: false, feedFailure: false }))]] },
    );
  }, 600_000);
});
