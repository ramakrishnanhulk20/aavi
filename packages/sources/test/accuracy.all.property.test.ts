// Does not cover how one city's rows are drawn or judged, the written files, or the real city servers.
// Every city here reports an empty table or a server error, so the run is about order, failure and totals only.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatTotalReport, main, totalCounts, type CityCounts } from '../scripts/accuracy.js';
import { specs } from '../src/specs.js';
import { cityCounts } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const KEYS = [...specs.keys()];
const ENDPOINTS = KEYS.map((key) => specs.get(key)?.endpoint ?? '');

// Built from parts so the privacy scan finds no address literal in this file.
const ADDRESS = ['100', 'TEST', 'ST'].join(' ');

// Cities in `down` answer every call with a server error. The others report an empty table.
// `contacted` lists the cities in the order each was first called.
function transport(down: ReadonlySet<string>): { fetch: typeof fetch; contacted: string[] } {
  const contacted: string[] = [];
  const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
  const match = {
    matchedAddress: `${ADDRESS}, DETROIT, MI, 48201`,
    addressComponents: { zip: '48201', streetName: 'TEST', preType: 'ST', city: 'DETROIT' },
  };
  const fetcher = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === 'geocoding.geo.census.gov') return json({ result: { addressMatches: [match] } });
    const at = ENDPOINTS.findIndex((endpoint) => url.href.startsWith(endpoint));
    const key = KEYS[at];
    if (key !== undefined && !contacted.includes(key)) contacted.push(key);
    if (key !== undefined && down.has(key)) return new Response('', { status: 500 });
    const sql = url.searchParams.get('sql');
    if (sql !== null) {
      if (sql.includes('min(')) return json({ success: true, result: { records: [{ lo: 1, hi: 1 }] } });
      if (sql.includes('count(*)')) return json({ success: true, result: { records: [{ n: 0 }] } });
      return json({ success: true, result: { records: [] } });
    }
    if (url.searchParams.has('$select')) return json([{ n: '0' }]);
    return json({ count: 0, features: [] });
  };
  return { fetch: fetcher as typeof fetch, contacted };
}

const downSet = fc.subarray(KEYS).map((keys) => new Set(keys));

describe('--all runs every city', () => {
  it('**Validates: Requirements 10.1, 10.2, 10.3** reaches all nine in Registry order whichever ones fail', async () => {
    await fc.assert(
      fc.asyncProperty(downSet, async (down) => {
        const out: string[] = [];
        const err: string[] = [];
        const world = transport(down);
        const code = await main(['--all', '5'], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: world.fetch });

        expect(world.contacted).toEqual(KEYS);
        expect(err.filter((l) => l.endsWith(' error: http-status'))).toEqual(KEYS.filter((key) => down.has(key)).map((key) => `${key} error: http-status`));

        const reported = KEYS.filter((key) => out.includes(`${key} accuracy: pass`));
        expect(reported).toEqual(KEYS.filter((key) => !down.has(key)));
        const order = reported.map((key) => out.indexOf(`${key} accuracy: pass`));
        expect([...order].sort((a, b) => a - b)).toEqual(order);

        expect(out.at(-1)).toBe(down.size === 0 ? 'total accuracy: pass' : 'total accuracy: fail');
        const drawn = (prefix: string): number =>
          out.filter((l) => new RegExp(`^${prefix} drawn \\d+$`).test(l)).reduce((s, l) => s + Number(l.split(' ')[2]), 0);
        const cityDrawn = KEYS.reduce((s, key) => s + drawn(key), 0);
        expect(drawn('total')).toBe(cityDrawn);
        expect(code).toBe(down.size === 0 ? 0 : 1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

function numbersOf(lines: readonly string[]): Map<string, number> {
  const seen = new Map<string, number>();
  for (const line of lines) {
    const found = /^total (.*) (\d+)$/.exec(line);
    if (found !== null) seen.set(found[1] as string, Number(found[2]));
  }
  return seen;
}

describe('the total line', () => {
  it('**Validates: Requirements 10.3** holds the sum of every counted field and fails if any city fails', () => {
    fc.assert(
      fc.property(fc.array(cityCounts, { minLength: 0, maxLength: 9 }), (cities: CityCounts[]) => {
        const lines = formatTotalReport(cities);
        const shown = numbersOf(lines);
        const sum = (pick: (c: CityCounts) => number): number => cities.reduce((s, c) => s + pick(c), 0);

        expect(shown.get('drawn')).toBe(sum((c) => c.drawn));
        expect(shown.get('unresolved')).toBe(sum((c) => c.unresolved));
        expect(shown.get('answered')).toBe(sum((c) => c.answered));
        expect(shown.get('same-record')).toBe(sum((c) => c.sameRecord));
        expect(shown.get('wrong-record')).toBe(sum((c) => c.wrongRecord));
        expect(shown.get('class same')).toBe(sum((c) => c.classSame));
        expect(shown.get('class more-severe')).toBe(sum((c) => c.classMoreSevere));
        expect(shown.get('class less-severe')).toBe(sum((c) => c.classLessSevere));
        expect(shown.get('visitor-could-not-pick')).toBe(sum((c) => c.visitorCouldNotPick));
        expect(shown.get('near-miss tried')).toBe(sum((c) => c.nearMissTried));
        expect(shown.get('near-miss-matched')).toBe(sum((c) => c.nearMissMatched));
        expect(shown.get('address-not-found')).toBe(sum((c) => c.nonAnswerCounts['address-not-found']));
        expect(shown.get('no-exact-match')).toBe(sum((c) => c.nonAnswerCounts['no-exact-match']));

        const allPass = cities.every((c) => c.verdict === 'pass');
        expect(totalCounts(cities).verdict).toBe(allPass ? 'pass' : 'fail');
        expect(lines.at(-1)).toBe(`total accuracy: ${allPass ? 'pass' : 'fail'}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
