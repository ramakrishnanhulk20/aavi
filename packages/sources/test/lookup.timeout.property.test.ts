// Does not cover the transport's size cap, redirects or error codes, or a stalled response body.
// Time is fake and the transport never settles, so no test waits for a real timeout.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { census, detroitSpec, lookup } from '../src/index.js';
import { CensusError } from '../src/census.js';
import { queryAddressAt, queryCandidates, queryCount, queryGroupedCounts, queryLayerEditDate, queryPartGroups } from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, sourceSpec, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const DEFAULT_MS = 10_000;
const GEOCODER_HOST = 'geocoding.geo.census.gov';

const limitOf = (spec: SourceSpec): number => spec.timeoutMs ?? DEFAULT_MS;

// A transport whose promise never settles and ignores the abort signal.
const neverSettles: Deps = { fetch: (() => new Promise<Response>(() => {})) as typeof fetch };

interface Watched<T> {
  done: () => boolean;
  result: Promise<T>;
}

function watch<T>(run: Promise<T>): Watched<T> {
  let finished = false;
  const result = run.finally(() => {
    finished = true;
  });
  // Rejections are read by the caller, so a pending one is never reported as unhandled.
  result.catch(() => {});
  return { done: () => finished, result };
}

// The call must still be pending one millisecond before its limit and finished at it.
async function expectLimit<T>(limit: number, run: () => Promise<T>): Promise<PromiseSettledResult<T>> {
  const watched = watch(run());
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(watched.done()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  const [settled] = await Promise.allSettled([watched.result]);
  expect(watched.done()).toBe(true);
  return settled!;
}

const specWithLimit: fc.Arbitrary<SourceSpec> = fc.oneof(
  sourceSpec,
  sourceSpec.map((s) => {
    const { timeoutMs: _unused, ...rest } = s;
    return rest as SourceSpec;
  }),
);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('timeouts', () => {
  it('Property 10: each Feed call times out at the spec limit, or 10000 without one', async () => {
    // Feature: arcgis-cities, Property 10: Each call times out at its own limit
    // **Validates: Requirements 5.4, 6.1, 6.2, 6.3, 13.4**
    await fc.assert(
      fc.asyncProperty(specWithLimit, async (spec) => {
        const limit = limitOf(spec);
        const calls: Array<() => Promise<{ kind: string; reason?: string }>> = [
          () => queryCandidates(spec, '1=1', neverSettles),
          () => queryLayerEditDate(spec, neverSettles),
          () => queryPartGroups(spec, neverSettles),
          () => queryCount(spec, undefined, neverSettles),
          () => queryAddressAt(spec, 0, neverSettles),
        ];
        if (spec.wholeLine) calls.push(() => queryGroupedCounts(spec, neverSettles));

        for (const call of calls) {
          const settled = await expectLimit(limit, call);
          expect(settled.status).toBe('fulfilled');
          if (settled.status === 'fulfilled') expect(settled.value).toEqual({ kind: 'failed', reason: 'timeout' });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 10: each Geocoder call times out at 10000 whatever the spec says', async () => {
    // Feature: arcgis-cities, Property 10: Each call times out at its own limit
    // **Validates: Requirements 6.1, 6.3**
    await fc.assert(
      fc.asyncProperty(word, async (text) => {
        const settled = await expectLimit(DEFAULT_MS, () => geocode(text, neverSettles));
        expect(settled.status).toBe('fulfilled');
        if (settled.status === 'fulfilled') expect(settled.value).toEqual({ ok: false, reason: 'timeout' });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 10: a lookup stalled at the first Geocoder call ends at 10000 for every spec', async () => {
    // Feature: arcgis-cities, Property 10: Each call times out at its own limit
    // **Validates: Requirements 6.1, 6.3**
    await fc.assert(
      fc.asyncProperty(specWithLimit, word, async (spec, typed) => {
        const settled = await expectLimit(DEFAULT_MS, () => lookup(spec, typed, neverSettles));
        expect(settled).toEqual({ status: 'fulfilled', value: { state: 'source-unavailable' } });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  type Stage = 'candidates' | 'confirm' | 'layer';
  const stages: Stage[] = ['candidates', 'confirm', 'layer'];

  // The stalled call is the only one that never answers. Earlier calls answer at once.
  const stagedFetch = (stage: Stage, visitor: unknown, typed: string, address: string): Deps => {
    const feedHost = new URL(detroitSpec.endpoint).host;
    return createFakeFetch((url): Scripted | undefined => {
      if (url.host === GEOCODER_HOST) {
        const input = url.searchParams.get('address') ?? '';
        if (input === typed || stage !== 'confirm') return { json: { result: { addressMatches: [visitor] } } };
        return { fault: 'timeout' };
      }
      if (url.host === feedHost) {
        const isQuery = url.pathname.endsWith('/query');
        if (isQuery && stage === 'candidates') return { fault: 'timeout' };
        if (isQuery) return { json: { features: [{ attributes: { [detroitSpec.addressField]: address } }] } };
        return stage === 'layer' ? { fault: 'timeout' } : { json: { editingInfo: { dataLastEditDate: 1700000000000 } } };
      }
      return undefined;
    }) satisfies { fetch: typeof fetch } as Deps;
  };

  it('Property 10 and 11: a stalled lookup call ends at its own limit and keeps no class, except the layer date', async () => {
    // Feature: arcgis-cities, Property 10: Each call times out at its own limit
    // Feature: arcgis-cities, Property 11: A timeout ends in a non-answer with no class
    // **Validates: Requirements 5.4, 6.1, 6.2, 6.3, 6.4, 6.6, 13.4**
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1000, max: 30000 }),
        fc.boolean(),
        fc.constantFrom(...stages),
        geocoderMatch,
        word,
        fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`),
        async (ms, withLimit, stage, visitor, street, typed) => {
          const base: SourceSpec = { ...detroitSpec, asOf: { kind: 'layer-edit' } };
          delete base.cityField;
          delete base.timeoutMs;
          const spec: SourceSpec = withLimit ? { ...base, timeoutMs: ms } : base;
          const limit = stage === 'confirm' ? DEFAULT_MS : limitOf(spec);
          const address = `${street} ROW`;
          const deps = stagedFetch(stage, visitor, typed, address);

          const settled = await expectLimit(limit, () => lookup(spec, typed, deps));
          expect(settled.status).toBe('fulfilled');
          if (settled.status !== 'fulfilled') return;

          if (stage === 'layer') {
            expect(settled.value.state).toBe('answer');
            if (settled.value.state === 'answer') expect(settled.value.asOf).toBe('date unavailable');
          } else {
            expect(settled.value).toEqual({ state: 'source-unavailable' });
            expect(Object.keys(settled.value)).toEqual(['state']);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 11: a census timeout gives a named error and no counts', async () => {
    // Feature: arcgis-cities, Property 11: A timeout ends in a non-answer with no class
    // **Validates: Requirements 6.4, 14.1**
    await fc.assert(
      fc.asyncProperty(specWithLimit, async (spec) => {
        const settled = await expectLimit(limitOf(spec), () => census(spec, neverSettles));
        expect(settled.status).toBe('rejected');
        if (settled.status !== 'rejected') return;
        expect(settled.reason).toBeInstanceOf(CensusError);
        expect((settled.reason as CensusError).kind).toBe('transport-limit');
        expect(Object.keys(settled.reason as object)).not.toContain('counts');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
