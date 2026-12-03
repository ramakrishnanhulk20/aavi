// Does not cover the compiled dist output, live calls or the recorder (see recorder*.test.ts).
// Each main runs with a fake io and the fake transport. No address is written in this file.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { main as censusMain } from '../scripts/census.js';
import { main as crosscheckMain } from '../scripts/crosscheck.js';
import { main as lookupMain } from '../scripts/lookup.js';
import { main as sampleMain } from '../scripts/sample.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec, specFor, specs } from '../src/specs.js';
import { resolveSource } from '../scripts/resolveSource.js';
import { depsFromEnv } from '../scripts/appToken.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { createFakeFetch, type Route } from './helpers/fakeFetch.js';
import { createCkanServer } from './helpers/ckanServer.js';
import { originalNineProblems } from './helpers/registryChecks.js';

const spec = detroitSpec;
const realKeys = [...specs.keys()];

function fixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

const censusReply = fixture('feed-census.json');
const countReply = fixture('feed-count.json');
const woodwardGeocode = fixture('geocode-2-woodward.json');
const feedCandidates = fixture('feed-candidates-2-woodward.json');
const candidateGeocodes = [1, 2, 3].map((n) => fixture(`geocode-candidate-${n}-2-woodward.json`));
const woodwardTyped: string = woodwardGeocode.result.input.address.address;

function fakeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

const isCountOnly = (url: URL) => url.searchParams.get('returnCountOnly') === 'true';

function censusRoute(count: unknown = countReply): Route {
  return (url) => ({ json: isCountOnly(url) ? count : censusReply });
}

function scriptsOf(url: URL): Record<string, string> {
  return JSON.parse(readFileSync(url, 'utf8')).scripts;
}

describe('package scripts', () => {
  const packageScripts = scriptsOf(new URL('../package.json', import.meta.url));
  const rootScripts = scriptsOf(new URL('../../../package.json', import.meta.url));

  const IPV4 = '--dns-result-order=ipv4first';

  it('defines crosscheck in the package and at the repo root', () => {
    expect(packageScripts.crosscheck).toBe(`node ${IPV4} dist/scripts/crosscheck.js`);
    expect(rootScripts.crosscheck).toBe('npm run crosscheck -w @aavi/sources --');
  });

  it('keeps the census, lookup and sample scripts in both files', () => {
    for (const name of ['census', 'lookup', 'sample']) {
      expect(packageScripts[name]).toBe(`node ${IPV4} dist/scripts/${name}.js`);
      expect(rootScripts[name]).toContain(`npm run ${name} -w @aavi/sources`);
    }
  });

  // The Pittsburgh server publishes an AAAA record that does not answer, so Node must try IPv4 first.
  it('puts the IPv4-first flag directly after node in every script that runs a file', () => {
    const running = Object.entries(packageScripts).filter(([, command]) => command.startsWith('node '));
    expect(running.map(([name]) => name).sort()).toEqual(['accuracy', 'agent-scope', 'census', 'crosscheck', 'fingerprint', 'gate', 'gen', 'lookup', 'prove', 'record-fixtures', 'sample']);
    for (const [, command] of running) expect(command.startsWith(`node ${IPV4} `)).toBe(true);
  });
});

describe('census script', () => {
  it('prints the census JSON and the yes line when the totals match', async () => {
    const fake = createFakeFetch(censusRoute());
    const { io, out, err } = fakeIo();
    const code = await censusMain([], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    // The census JSON prints one escaped line per row, then the verdict line.
    expect(JSON.parse(out.slice(0, -1).join('\n')).total).toBe(253950);
    expect(out.at(-1)).toBe('returnCountOnly total equals census total: yes');
  });

  it('prints both totals and MISMATCH and exits non-zero on a difference', async () => {
    const fake = createFakeFetch(censusRoute({ count: 7 }));
    const { io, out } = fakeIo();
    const code = await censusMain([], io, { fetch: fake.fetch });

    expect(code).not.toBe(0);
    const last = out.at(-1)!;
    expect(last).toContain('7');
    expect(last).toContain('253950');
    expect(last).toContain('MISMATCH');
  });

  it('prints error: <kind> when the Feed returns an error object', async () => {
    const fake = createFakeFetch(() => ({ json: { error: { code: 400, message: 'Invalid query' } } }));
    const { io, out, err } = fakeIo();
    const code = await censusMain([], io, { fetch: fake.fetch });

    expect(code).not.toBe(0);
    expect(out).toEqual([]);
    expect(err).toEqual(['error: feed-error']);
  });

  it('prints error: <kind> when the count call fails after the census', async () => {
    const fake = createFakeFetch((url) => (isCountOnly(url) ? { fault: 'server-error' } : { json: censusReply }));
    const { io, err } = fakeIo();
    const code = await censusMain([], io, { fetch: fake.fetch });

    expect(code).not.toBe(0);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^error: [a-z-]+$/);
  });
});

describe('lookup script', () => {
  function lookupRoute(): Route {
    const replies = new Map<string, unknown>([[woodwardTyped, woodwardGeocode]]);
    for (const reply of candidateGeocodes) replies.set(reply.result.input.address.address, reply);
    return (url) => {
      if (url.href.startsWith(GEOCODER_URL)) {
        const reply = replies.get(url.searchParams.get('address') ?? '');
        return reply === undefined ? undefined : { json: reply };
      }
      return { json: feedCandidates };
    };
  }

  it('prints one result and exits 0 for one argument', async () => {
    const fake = createFakeFetch(lookupRoute());
    const { io, out, err } = fakeIo();
    const code = await lookupMain([woodwardTyped], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]!).state).toBe('answer');
  });

  it('prints usage, exits non-zero and makes no call without an argument', async () => {
    const fake = createFakeFetch(lookupRoute());
    const { io, out, err } = fakeIo();
    const code = await lookupMain([], io, { fetch: fake.fetch });

    expect(code).not.toBe(0);
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^usage:/);
    expect(fake.calls()).toBe(0);
  });

  it('prints usage and makes no call for an empty or blank argument', async () => {
    for (const arg of ['', '   ']) {
      const fake = createFakeFetch(lookupRoute());
      const { io, out, err } = fakeIo();
      const code = await lookupMain([arg], io, { fetch: fake.fetch });

      expect(code).not.toBe(0);
      expect(out).toEqual([]);
      expect(err[0]).toMatch(/^usage:/);
      expect(fake.calls()).toBe(0);
    }
  });

  it('prints usage and makes no call for more than two arguments', async () => {
    const fake = createFakeFetch(lookupRoute());
    const { io, err } = fakeIo();
    const code = await lookupMain(['detroit', woodwardTyped, 'extra'], io, { fetch: fake.fetch });

    expect(code).not.toBe(0);
    expect(err[0]).toMatch(/^usage:/);
    expect(fake.calls()).toBe(0);
  });

  it('prints a named non-answer and never the typed address when the transport fails', async () => {
    const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
    const { io, out, err } = fakeIo();
    const code = await lookupMain([woodwardTyped], io, { fetch: fake.fetch });

    // A failed lookup is a named non-answer, so it prints as a result and exits 0.
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({ state: 'source-unavailable' });
    expect([...out, ...err].join('\n')).not.toContain(woodwardTyped);
  });
});

describe('sample script', () => {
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

  it('prints usage with no address and makes no call for a bad count', async () => {
    for (const argv of [[], ['0'], ['101'], ['abc'], ['-3'], ['2.5'], ['detroit', 'abc'], ['detroit', '0'], ['detroit', '5', '6']]) {
      const fake = createFakeFetch(() => ({ json: { count: 3 } }));
      const { io, out, err } = fakeIo();
      const code = await sampleMain(argv, io, { fetch: fake.fetch });

      expect(code).not.toBe(0);
      expect(out).toEqual([]);
      expect(err).toHaveLength(1);
      expect(err[0]).toMatch(/^usage:/);
      expect(err[0]).not.toMatch(/\d+ [A-Z]+ ST/);
      expect(fake.calls()).toBe(0);
    }
  });

  it('prints error: <kind> and no sampled address when a row request fails', async () => {
    const addresses = makeAddresses(3);
    const fake = createFakeFetch((url) => {
      if (isCountOnly(url)) return { json: { count: addresses.length } };
      return { fault: 'server-error' };
    });
    const { io, out, err } = fakeIo();
    const code = await sampleMain(['3'], io, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(code).not.toBe(0);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^error: [a-z-]+$/);
    const everything = [...out, ...err].join('\n');
    for (const address of addresses) expect(everything).not.toContain(address);
  });
});

describe('crosscheck script', () => {
  it('prints usage and makes no call for more than one argument', async () => {
    const fake = createFakeFetch(() => ({ json: {} }));
    const { io, out, err } = fakeIo();
    const code = await crosscheckMain(['detroit', 'extra'], io, { fetch: fake.fetch });

    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^usage:/);
    expect(fake.calls()).toBe(0);
  });

  it('prints error: <kind> only when the Feed returns an error object', async () => {
    const fake = createFakeFetch(() => ({ json: { error: { code: 400, message: 'Invalid query' } } }));
    const { io, out, err } = fakeIo();
    const code = await crosscheckMain([], io, { fetch: fake.fetch });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['error: feed-error']);
  });
});

describe('source key argument', () => {
  const failAll: Route = () => ({ fault: 'server-error' });
  const denver = specFor('denver')!;

  it('census, sample and crosscheck query the named source, and none given means detroit', async () => {
    const cases: Array<[string, typeof censusMain, string[], string[]]> = [
      ['census', censusMain, ['denver'], []],
      ['sample', sampleMain, ['denver', '2'], ['2']],
      ['crosscheck', crosscheckMain, ['denver'], []],
    ];
    for (const [, main, keyed, plain] of cases) {
      const named = createFakeFetch(failAll);
      await main(keyed, fakeIo().io, { fetch: named.fetch });
      expect(named.urls[0]!.startsWith(denver.endpoint)).toBe(true);

      const fallback = createFakeFetch(failAll);
      await main(plain, fakeIo().io, { fetch: fallback.fetch });
      expect(fallback.urls[0]!.startsWith(spec.endpoint)).toBe(true);
    }
  });

  it('lookup with a key and an address reads the address, not the key', async () => {
    const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
    const { io, out } = fakeIo();
    const code = await lookupMain(['denver', woodwardTyped], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({ state: 'source-unavailable' });
    expect(fake.calls()).toBeGreaterThan(0);
    expect(fake.urls.some((u) => u.includes(encodeURIComponent('denver')))).toBe(false);
  });

  it('refuses constructor, __proto__, the empty key and a wrong-case key with no request', async () => {
    for (const key of ['constructor', '__proto__', 'toString', '', 'Detroit', 'DENVER']) {
      const runs: Array<[string, typeof censusMain, string[]]> = [
        ['lookup', lookupMain, [key, woodwardTyped]],
        ['census', censusMain, [key]],
        ['sample', sampleMain, [key, '3']],
        ['crosscheck', crosscheckMain, [key]],
      ];
      for (const [, main, argv] of runs) {
        const fake = createFakeFetch(failAll);
        const { io, out, err } = fakeIo();
        const code = await main(argv, io, { fetch: fake.fetch });

        expect(code).toBe(1);
        expect(out).toEqual([]);
        expect(err).toEqual(['error: unknown-source']);
        expect(fake.calls()).toBe(0);
      }
    }
  });
});

describe('nys key and the app token', () => {
  const failAll: Route = () => ({ fault: 'server-error' });
  const nys = specFor('nys')!;
  const token = 'planted-token-0123456789abcdef';

  it('depsFromEnv returns the token when set and nothing when unset or empty', () => {
    expect(depsFromEnv({ SOCRATA_APP_TOKEN: token })).toEqual({ appToken: token });
    expect(depsFromEnv({})).toEqual({});
    expect(depsFromEnv({ SOCRATA_APP_TOKEN: '' })).toEqual({});
    expect(depsFromEnv({ SOCRATA_APP_TOKEN: undefined })).toEqual({});
  });

  it('census, sample and crosscheck accept nys and query its endpoint', async () => {
    const cases: Array<[typeof censusMain, string[]]> = [
      [censusMain, ['nys']],
      [sampleMain, ['nys', '2']],
      [crosscheckMain, ['nys']],
    ];
    for (const [main, argv] of cases) {
      const fake = createFakeFetch(failAll);
      const { io, err } = fakeIo();
      await main(argv, io, { fetch: fake.fetch });
      expect(err).not.toContain('error: unknown-source');
      expect(fake.urls.length).toBeGreaterThan(0);
      expect(fake.urls[0]!.startsWith(nys.endpoint)).toBe(true);
    }
  });

  it('lookup accepts nys and does not put the key in a request', async () => {
    const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
    const { io, out, err } = fakeIo();
    const code = await lookupMain(['nys', woodwardTyped], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(JSON.parse(out[0]!)).toEqual({ state: 'source-unavailable' });
    expect(fake.urls.some((u) => u.includes('nys'))).toBe(false);
  });

  it('a planted token never appears in any output and only goes to the spec host', async () => {
    const runs: Array<[typeof censusMain, string[]]> = [
      [lookupMain, ['nys', woodwardTyped]],
      [censusMain, ['nys']],
      [sampleMain, ['nys', '2']],
      [crosscheckMain, ['nys']],
      [lookupMain, ['bogus', woodwardTyped]],
    ];
    for (const [main, argv] of runs) {
      for (const route of [failAll, () => ({ json: {} }), () => ({ fault: 'transport-error' as const })]) {
        const fake = createFakeFetch(route);
        const { io, out, err } = fakeIo();
        await main(argv, io, { fetch: fake.fetch, ...depsFromEnv({ SOCRATA_APP_TOKEN: token }) });

        const everything = [...out, ...err].join('\n');
        expect(everything).not.toContain(token);
        expect(everything).not.toContain(woodwardTyped);
        fake.urls.forEach((url, i) => {
          expect(url).not.toContain(token);
          if (new URL(url).host !== new URL(nys.endpoint).host) {
            expect(fake.requestHeaders[i]!['x-app-token']).toBeUndefined();
          }
        });
      }
    }
  });

  it('an unknown key prints only the fixed word, with no key, address or token', async () => {
    const fake = createFakeFetch(failAll);
    const { io, out, err } = fakeIo();
    const code = await lookupMain(['nope-key', woodwardTyped], io, { fetch: fake.fetch, appToken: token });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['error: unknown-source']);
    expect(fake.calls()).toBe(0);
  });
});

describe('pittsburgh key and the CKAN source', () => {
  const pittsburgh = specFor('pittsburgh')!;
  const LEAD = pittsburgh.resource as string;
  const ADDRESSES = pittsburgh.addressTable!.resource;
  const statuses = ['LEAD', 'NOT LEAD', 'UNKNOWN'];
  const sampledStreets = ['QXZVWB ST', 'JKMPRT AVE', 'HGFDSN RD'];

  function server() {
    const leadRows = sampledStreets.map((_, i) => ({
      _id: i + 1,
      parcel_id: `P${i + 1}`,
      public_status: statuses[i % 3],
      private_status: statuses[(i + 1) % 3],
    }));
    const rows = sampledStreets.map((street, i) => ({
      PARID: `P${i + 1}`,
      PROPERTYHOUSENUM: String(100 + i),
      PROPERTYADDRESS: street,
      PROPERTYZIP: '15201',
    }));
    return createCkanServer({
      leadResource: LEAD,
      leadRows,
      address: { resource: ADDRESSES, rows, leadKey: 'parcel_id', key: 'PARID' },
    });
  }

  // No geocoder match, so a sampled home ends as unresolved and nothing about it is printed.
  function withGeocoder(ckan: ReturnType<typeof server>, asked: string[] = []) {
    return createFakeFetch((url, call) => {
      if (url.host === 'geocoding.geo.census.gov') {
        asked.push(url.searchParams.get('address') ?? '');
        return { json: { result: { addressMatches: [] } } };
      }
      return ckan.route(url, call);
    });
  }

  function expectClean(lines: string[], extra: string[] = []) {
    const text = lines.join('\n');
    expect(text).not.toMatch(/\bSELECT\b|\bFROM\b|\bJOIN\b|\bWHERE\b/i);
    expect(text).not.toContain('pittsburgh');
    expect(text).not.toContain(LEAD);
    expect(text).not.toContain(ADDRESSES);
    for (const word of [...sampledStreets, ...extra]) expect(text).not.toContain(word);
  }

  it('census accepts the key, prints the combined-sides census and matches the count', async () => {
    const ckan = server();
    const { io, out, err } = fakeIo();
    const code = await censusMain(['pittsburgh'], io, { fetch: ckan.fetch });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    const result = JSON.parse(out.slice(0, -1).join('\n'));
    expect(result.total).toBe(3);
    expect(result.basis).toBe('combined sides');
    expect(out.at(-1)).toBe('returnCountOnly total equals census total: yes');
    expectClean(out.slice(-1));
  });

  it('crosscheck accepts the key and prints totals without SQL', async () => {
    const ckan = server();
    const { io, out, err } = fakeIo();
    const code = await crosscheckMain(['pittsburgh'], io, { fetch: ckan.fetch });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(out).toContain('rows total 3');
    expectClean(out);
  });

  it('sample accepts the key and prints no matched address of a sampled home', async () => {
    const ckan = server();
    const asked: string[] = [];
    const fake = withGeocoder(ckan, asked);
    const { io, out, err } = fakeIo();
    const code = await sampleMain(['pittsburgh', '3'], io, { fetch: fake.fetch, randomInt: (max) => max - 1 });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(out[0]).toContain('selected: 3');
    expect(asked).toHaveLength(3);
    expectClean(out, asked);
  });

  it('sample prints only a failure kind when a CKAN request fails', async () => {
    const ckan = createCkanServer({
      leadResource: LEAD,
      leadRows: [{ _id: 1, parcel_id: 'P1' }],
      address: { resource: ADDRESSES, rows: [], leadKey: 'parcel_id', key: 'PARID' },
      faults: { 'sample-row': 'http-500' },
    });
    const { io, out, err } = fakeIo();
    const code = await sampleMain(['pittsburgh', '1'], io, { fetch: ckan.fetch, randomInt: () => 0 });

    expect(code).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^error: [a-z-]+$/);
    expectClean([...out, ...err]);
  });

  it('lookup reads the address, not the key, and prints a named non-answer without the typed address', async () => {
    const ckan = server();
    const fake = createFakeFetch((url, call) =>
      url.host === 'geocoding.geo.census.gov' ? { fault: 'transport-error' } : ckan.route(url, call),
    );
    const { io, out, err } = fakeIo();
    const code = await lookupMain(['pittsburgh', woodwardTyped], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(JSON.parse(out[0]!)).toEqual({ state: 'source-unavailable' });
    expect(fake.urls.some((u) => u.includes('pittsburgh'))).toBe(false);
    expectClean([...out, ...err], [woodwardTyped]);
  });

  it('a key near pittsburgh prints only the fixed word and makes no request', async () => {
    for (const key of ['Pittsburgh', 'PITTSBURGH', 'pittsburgh ', 'pittsburg']) {
      for (const [main, argv] of [
        [lookupMain, [key, woodwardTyped]],
        [censusMain, [key]],
        [sampleMain, [key, '2']],
        [crosscheckMain, [key]],
      ] as Array<[typeof censusMain, string[]]>) {
        const fake = createFakeFetch(() => ({ fault: 'server-error' }));
        const { io, out, err } = fakeIo();
        const code = await main(argv, io, { fetch: fake.fetch });

        expect(code).toBe(1);
        expect(out).toEqual([]);
        expect(err).toEqual(['error: unknown-source']);
        expect(fake.calls()).toBe(0);
      }
    }
  });

  it('keeps the nine original sources registered with their keys', () => {
    expect(originalNineProblems(specs)).toEqual([]);
  });
});

describe('Property 14', () => {
  const swapCase = (key: string, flips: boolean[]) =>
    [...key].map((ch, i) => (flips[i % flips.length] ? ch.toUpperCase() : ch)).join('');

  const notRegistered = fc.oneof(
    fc.string({ maxLength: 20 }),
    fc.constantFrom('', 'constructor', '__proto__', 'hasOwnProperty', 'prototype', 'toString'),
    fc
      .tuple(fc.constantFrom(...realKeys), fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }))
      .map(([key, flips]) => swapCase(key, flips)),
  ).filter((s) => !specs.has(s));

  // Feature: arcgis-cities, Property 14: Only a registered key names a source
  it('resolves a spec only for an exact registry key; any other key is refused with zero requests', async () => {
    await fc.assert(
      fc.asyncProperty(notRegistered, async (key) => {
        expect(resolveSource(key)).toBe('unknown-source');

        const runs: Array<[typeof censusMain, string[]]> = [
          [lookupMain, [key, woodwardTyped]],
          [censusMain, [key]],
          [sampleMain, [key, '3']],
          [crosscheckMain, [key]],
        ];
        for (const [main, argv] of runs) {
          const fake = createFakeFetch(() => ({ fault: 'server-error' }));
          const { io, out, err } = fakeIo();
          const code = await main(argv, io, { fetch: fake.fetch });

          expect(code).toBe(1);
          expect(out).toEqual([]);
          expect(err).toEqual(['error: unknown-source']);
          expect(fake.calls()).toBe(0);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );

    for (const key of realKeys) expect(resolveSource(key)).toBe(specFor(key));
  });
});
