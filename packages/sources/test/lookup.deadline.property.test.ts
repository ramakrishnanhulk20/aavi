// Does not cover the lookup route, the rate-limit draw, or the Count_Route. Time is fake and the
// transport is scripted, so no test waits for a real second.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detroitSpec, lookup, startDeadline } from '../src/index.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, word, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLine, lettersOfText } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so the budget property draws readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

const GEOCODER_HOST = 'geocoding.geo.census.gov';
const GEOCODER_LIMIT = 10_000;
const FEED_LIMIT = 25_000;
const BUDGET = 30_000;
const FEED_HOST = new URL(detroitSpec.endpoint).host;

const spec: SourceSpec = (() => {
  const base: SourceSpec = { ...detroitSpec, asOf: { kind: 'none' }, timeoutMs: FEED_LIMIT };
  delete base.cityField;
  return base;
})();

interface Started {
  host: string;
  at: number;
  abortedAt?: number;
}

type CandidateTime = number | 'never';

// The first Census call takes `geocodeMs`. The first feed query takes `candidateMs` or never answers.
// Every other call answers at once. Each call records the clock when it starts and when it is aborted,
// and the limit a call was given is read from that gap, never from the code under test.
function scripted(visitor: GeneratedMatch, street: string, geocodeMs: number, candidateMs: CandidateTime) {
  let geocoderCalls = 0;
  let feedQueries = 0;
  const started: Started[] = [];
  const inner = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const first = geocoderCalls++ === 0;
      return { json: { result: { addressMatches: [visitor] } }, latencyMs: first ? geocodeMs : 0 };
    }
    if (url.host !== FEED_HOST) return undefined;
    if (!url.pathname.endsWith('/query')) return { json: { editingInfo: { dataLastEditDate: 1700000000000 } } };
    const first = feedQueries++ === 0;
    if (first && candidateMs === 'never') return { fault: 'timeout' };
    const attributes = { OBJECTID: 1, [spec.addressField]: rowLine(visitor.matchedAddress, lettersOfText(street)) };
    return { json: { features: [{ attributes }] }, latencyMs: first && typeof candidateMs === 'number' ? candidateMs : 0 };
  });
  const recording = ((input: string | URL | Request, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const entry: Started = { host: new URL(raw).host, at: Date.now() };
    started.push(entry);
    init?.signal?.addEventListener('abort', () => (entry.abortedAt = Date.now()), { once: true });
    return inner.fetch(input, init);
  }) as typeof fetch;
  return { started, fetch: recording };
}

async function runUntil(ms: number, run: () => Promise<unknown>): Promise<{ endedAt: number | null }> {
  const t0 = Date.now();
  let endedAt: number | null = null;
  const result = run().then(() => {
    endedAt = Date.now() - t0;
  });
  result.catch(() => {});
  await vi.advanceTimersByTimeAsync(ms);
  return { endedAt };
}

const streetName: fc.Arbitrary<string> = word;
const sampleVisitor: GeneratedMatch = fc.sample(readableMatch, { seed: 7 })[0]!;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('one deadline bounds a whole lookup', () => {
  it('a 9.5-second geocode followed by a candidate call that never answers ends by 30 seconds', async () => {
    const deadline = startDeadline(BUDGET);
    const net = scripted(sampleVisitor, 'MAIN', 9_500, 'never');
    const deps: Deps = { fetch: net.fetch, deadline };
    const { endedAt } = await runUntil(BUDGET + 1, () => lookup(spec, sampleVisitor.matchedAddress, deps));
    expect(net.started.filter((s) => s.host === FEED_HOST).length).toBeGreaterThan(0);
    expect(endedAt).not.toBeNull();
    expect(endedAt as number).toBeLessThanOrEqual(BUDGET + 1);
  });

  it('a geocode that uses the whole deadline starts no candidate call', async () => {
    const deadline = startDeadline(9_500);
    const net = scripted(sampleVisitor, 'MAIN', 9_500, 'never');
    const deps: Deps = { fetch: net.fetch, deadline };
    const { endedAt } = await runUntil(BUDGET, () => lookup(spec, sampleVisitor.matchedAddress, deps));
    expect(endedAt).not.toBeNull();
    expect(net.started.filter((s) => s.host === FEED_HOST)).toEqual([]);
  });

  it('a first call that starts 29 seconds after entry gets 1 second, not 30', async () => {
    const deadline = startDeadline(BUDGET);
    await vi.advanceTimersByTimeAsync(29_000);
    const net = scripted(sampleVisitor, 'MAIN', 60_000, 'never');
    const deps: Deps = { fetch: net.fetch, deadline };
    const t0 = Date.now();
    let done = false;
    const result = lookup(spec, sampleVisitor.matchedAddress, deps).finally(() => (done = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(Date.now() - t0).toBe(1_000);
    await result;
  });

  it('for any geocode time, candidate time and budget, the lookup ends by the budget plus one tick, starts no call at zero remaining, and gives each call the lesser limit', async () => {
    // Feature: m8-fixes-2, Property 22: One deadline bounds a whole lookup
    // **Validates: Requirements 22.2, 22.3, 22.6, 22.7, 22.8**
    const candidateTime: fc.Arbitrary<CandidateTime> = fc.oneof(
      fc.constant<CandidateTime>('never'),
      fc.integer({ min: 0, max: 40_000 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 10_000 }),
        candidateTime,
        fc.integer({ min: 1_000, max: BUDGET }),
        readableMatch,
        streetName,
        async (geocodeMs, candidateMs, budget, visitor, street) => {
          const deadline = startDeadline(budget);
          const net = scripted(visitor, street, geocodeMs, candidateMs);
          const deps: Deps = { fetch: net.fetch, deadline };
          const { endedAt } = await runUntil(budget + 1, () => lookup(spec, visitor.matchedAddress, deps));

          expect(endedAt).not.toBeNull();
          expect(endedAt as number).toBeLessThanOrEqual(budget + 1);

          for (const call of net.started) {
            const left = deadline.at - call.at;
            expect(left).toBeGreaterThan(0);
            if (call.abortedAt === undefined) continue;
            const own = call.host === GEOCODER_HOST ? GEOCODER_LIMIT : FEED_LIMIT;
            expect(call.abortedAt - call.at).toBe(Math.min(own, left));
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
