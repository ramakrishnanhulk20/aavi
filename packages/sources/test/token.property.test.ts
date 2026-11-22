// Does not cover the header on a request with no token set by other means than Deps (the
// transport is in net.test.ts), nor the wording of an answer. Every token, address and ZIP is generated at run time.
import fc from 'fast-check';
import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main as crosscheck } from '../scripts/crosscheck.js';
import { depsFromEnv } from '../scripts/appToken.js';
import { layerEditAsOf } from '../src/asof.js';
import { census, lookup, specFor } from '../src/index.js';
import { queryAddressAt, queryCount } from '../src/feed.js';
import { runSample } from '../src/sample.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, type GeneratedMatch } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { rowIdFor } from './helpers/rowIds.js';

const nys = specFor('nys') as SourceSpec;
const detroit = specFor('detroit') as SourceSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const ELSEWHERE_HOST = 'elsewhere.example.test';

type Mode = 'ok' | 'same-host-redirect' | 'other-host-redirect' | 'http-error' | 'network-error';
const modeArb = fc.constantFrom<Mode>('ok', 'same-host-redirect', 'other-host-redirect', 'http-error', 'network-error');

// Letters and digits only, long enough that a copy inside generated address text is not a chance match.
const tokenArb = fc.stringMatching(/^[A-Za-z0-9]{16,40}$/);
// Absent, empty and set: only a non-empty token may ever be sent.
const tokenOrNone = fc.oneof(tokenArb, fc.constant(''), fc.constant(undefined));

const typedArb = fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`);

afterEach(() => {
  vi.restoreAllMocks();
});

function scriptFor(spec: SourceSpec, visitor: GeneratedMatch, mode: Mode) {
  const feedHost = new URL(spec.endpoint).host;
  const zip = visitor.addressComponents.zip;
  return (url: URL): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) return { json: { result: { addressMatches: [visitor] } } };
    if (url.host !== feedHost) return undefined;
    if (mode === 'http-error') return { status: 500, json: {} };
    if (mode === 'network-error') return { fault: 'transport-error' };
    if (mode === 'other-host-redirect') return { redirectTo: `https://${ELSEWHERE_HOST}/collect` };
    if (mode === 'same-host-redirect' && url.searchParams.get('hop') === null) {
      return { redirectTo: `${url.origin}${url.pathname}${url.search}${url.search === '' ? '?' : '&'}hop=1` };
    }
    if (spec.dialect !== 'socrata') return { json: {} };
    if (url.pathname.startsWith('/api/views')) return { json: { rowsUpdatedAt: 1_700_000_000 } };
    const select = url.searchParams.get('$select') ?? '';
    if (url.searchParams.has('$group')) {
      return {
        json: [
          { sl_category: 'Lead', current_public_side_sl: 'Lead', customer_sl_material: 'Copper', n: '3' },
          { sl_category: 'Unknown', current_public_side_sl: 'Unknown', customer_sl_material: 'Unknown', n: '2' },
        ],
      };
    }
    if (select === 'count(*) as n') return { json: [{ n: '3' }] };
    if (url.searchParams.has('$offset')) return { json: [{ ':id': rowIdFor(0) }] };
    if ((url.searchParams.get('$where') ?? '').startsWith(':id = ')) {
      return { json: [{ street_address: '65 NIAGARA SQ', zip_code: zip }] };
    }
    return {
      json: [
        {
          street_address: '65 NIAGARA SQ',
          zip_code: zip,
          sl_category: 'Lead',
          current_public_side_sl: 'Lead',
          customer_sl_material: 'Copper',
        },
      ],
    };
  };
}

interface Seen {
  headers: Array<Record<string, string>>;
  urls: string[];
  text: string;
}

// Runs every operation that can reach the feed and gathers everything a person or a log could see.
async function runAll(spec: SourceSpec, token: string | undefined, visitor: GeneratedMatch, typed: string, mode: Mode): Promise<Seen> {
  const fake = createFakeFetch(scriptFor(spec, visitor, mode));
  const env: Record<string, string | undefined> = { SOCRATA_APP_TOKEN: token };
  const deps = { ...depsFromEnv(env), fetch: fake.fetch, randomInt: () => 0 };

  const logged: string[] = [];
  const record = (...args: unknown[]): void => {
    logged.push(args.map((a) => inspect(a, { depth: 6 })).join(' '));
  };
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation(record);
  }
  const passThrough = (write: typeof process.stdout.write) =>
    ((chunk: unknown, ...rest: unknown[]) => {
      logged.push(typeof chunk === 'string' ? chunk : inspect(chunk));
      return (write as (...a: unknown[]) => boolean).call(process.stdout, chunk, ...rest);
    }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(passThrough(process.stdout.write.bind(process.stdout)));
  vi.spyOn(process.stderr, 'write').mockImplementation(passThrough(process.stderr.write.bind(process.stderr)));

  const outputs: unknown[] = [];
  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    try {
      outputs.push(await run());
    } catch (error) {
      outputs.push(inspect(error, { depth: 8 }));
    }
  };

  await attempt(() => lookup(spec, typed, deps));
  await attempt(() => census(spec, deps));
  await attempt(() => queryCount(spec, undefined, deps));
  await attempt(() => queryAddressAt(spec, 0, deps));
  await attempt(() => runSample(spec, 1, deps));
  await attempt(() => layerEditAsOf(spec, deps));
  await attempt(async () => {
    const io = { out: (line: string) => outputs.push(line), err: (line: string) => outputs.push(line) };
    return crosscheck([spec.key], io, deps);
  });

  return { headers: fake.requestHeaders, urls: fake.urls, text: [...logged, ...outputs.map((o) => (typeof o === 'string' ? o : JSON.stringify(o)))].join('\n') };
}

function checkRequests(spec: SourceSpec, token: string | undefined, seen: Seen, mode: Mode): void {
  const feedHost = new URL(spec.endpoint).host;
  const sends = spec.dialect === 'socrata' && typeof token === 'string' && token !== '';
  expect(seen.urls.length).toBe(seen.headers.length);
  seen.urls.forEach((raw, i) => {
    const host = new URL(raw).host;
    const headers = seen.headers[i] as Record<string, string>;
    // The token can reach the spec's own host, as the one header, and nowhere else.
    expect(host === feedHost || host === GEOCODER_HOST).toBe(true);
    if (sends && host === feedHost) expect(headers['x-app-token']).toBe(token);
    else expect(Object.hasOwn(headers, 'x-app-token')).toBe(false);
    if (typeof token === 'string' && token !== '') {
      expect(raw.includes(token)).toBe(false);
      for (const [name, value] of Object.entries(headers)) {
        if (name !== 'x-app-token') expect(value.includes(token)).toBe(false);
      }
    }
  });
  if (mode === 'same-host-redirect' && spec.dialect === 'socrata') {
    expect(seen.urls.some((u) => new URL(u).searchParams.get('hop') === '1')).toBe(true);
  }
}

describe('app token', () => {
  it('Property 21: the token reaches only the spec own Socrata host, as X-App-Token', async () => {
    // Feature: socrata-nys, Property 21: The token reaches only the spec's own Socrata host
    // **Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.9, 18.9**
    await fc.assert(
      fc.asyncProperty(tokenOrNone, geocoderMatch, typedArb, modeArb, async (token, visitor, typed, mode) => {
        const seen = await runAll(nys, token, visitor, typed, mode);
        expect(seen.urls.length).toBeGreaterThan(0);
        checkRequests(nys, token, seen, mode);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: no ArcGIS request carries the token', async () => {
    // Feature: socrata-nys, Property 21: The token reaches only the spec's own Socrata host
    // **Validates: Requirements 12.3, 12.9, 18.9**
    await fc.assert(
      fc.asyncProperty(tokenArb, geocoderMatch, typedArb, modeArb, async (token, visitor, typed, mode) => {
        const seen = await runAll(detroit, token, visitor, typed, mode);
        expect(seen.urls.length).toBeGreaterThan(0);
        checkRequests(detroit, token, seen, mode);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: no error value, log line, result or script output holds the token', async () => {
    // Feature: socrata-nys, Property 21: The token reaches only the spec's own Socrata host
    // **Validates: Requirements 12.5, 12.9, 12.10, 18.10**
    await fc.assert(
      fc.asyncProperty(tokenArb, geocoderMatch, typedArb, modeArb, fc.constantFrom(nys, detroit), async (token, visitor, typed, mode, spec) => {
        const seen = await runAll(spec, token, visitor, typed, mode);
        expect(seen.text.includes(token)).toBe(false);
        vi.restoreAllMocks();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: a redirect to another host is refused with no second request', async () => {
    // Feature: socrata-nys, Property 21: The token reaches only the spec's own Socrata host
    // **Validates: Requirements 12.4, 12.9**
    await fc.assert(
      fc.asyncProperty(tokenArb, geocoderMatch, typedArb, async (token, visitor, typed) => {
        const seen = await runAll(nys, token, visitor, typed, 'other-host-redirect');
        expect(seen.urls.some((u) => new URL(u).host === ELSEWHERE_HOST)).toBe(false);
        checkRequests(nys, token, seen, 'other-host-redirect');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: without a token no request carries the header', async () => {
    // Feature: socrata-nys, Property 21: The token reaches only the spec's own Socrata host
    // **Validates: Requirements 12.2, 12.3**
    await fc.assert(
      fc.asyncProperty(fc.constantFrom<string | undefined>('', undefined), geocoderMatch, typedArb, modeArb, async (token, visitor, typed, mode) => {
        const seen = await runAll(nys, token, visitor, typed, mode);
        expect(seen.headers.every((h) => !Object.hasOwn(h, 'x-app-token'))).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
