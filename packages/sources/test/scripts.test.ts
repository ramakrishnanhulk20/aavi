// Does not cover the compiled dist output or live calls. Each script's main runs with a fake io and the
// fake transport. Every address is read from a fixture or built at run time. None is written in this file.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { main as censusMain } from '../scripts/census.js';
import { main as lookupMain } from '../scripts/lookup.js';
import { main as sampleMain } from '../scripts/sample.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Route } from './helpers/fakeFetch.js';

const spec = detroitSpec;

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

  it('defines crosscheck in the package and at the repo root', () => {
    expect(packageScripts.crosscheck).toBe('node dist/scripts/crosscheck.js');
    expect(rootScripts.crosscheck).toBe('npm run crosscheck -w @aavi/sources');
  });

  it('keeps the census, lookup and sample scripts in both files', () => {
    for (const name of ['census', 'lookup', 'sample']) {
      expect(packageScripts[name]).toBe(`node dist/scripts/${name}.js`);
      expect(rootScripts[name]).toContain(`npm run ${name} -w @aavi/sources`);
    }
  });
});

describe('census script', () => {
  it('prints the census JSON and the yes line when the totals match', async () => {
    const fake = createFakeFetch(censusRoute());
    const { io, out, err } = fakeIo();
    const code = await censusMain([], io, { fetch: fake.fetch });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(JSON.parse(out[0]!).total).toBe(253950);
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

  it('prints usage and makes no call for more than one argument', async () => {
    const fake = createFakeFetch(lookupRoute());
    const { io, err } = fakeIo();
    const code = await lookupMain([woodwardTyped, 'extra'], io, { fetch: fake.fetch });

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
    for (const argv of [[], ['0'], ['101'], ['abc'], ['-3'], ['2.5'], ['5', '6']]) {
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
