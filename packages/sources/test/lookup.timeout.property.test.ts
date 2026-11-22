// Does not cover the transport's size cap, redirects or error codes, or a stalled response body.
// Time is fake and the transport never settles, so no test waits for a real timeout.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { census, detroitSpec, lookup, specFor } from '../src/index.js';
import { CensusError } from '../src/census.js';
import { queryAddressAt, queryCandidates, queryCount, queryGroupedCounts, queryLayerEditDate, queryPartGroups } from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { extendedSourceSpec, geocoderMatch, houseNumber, sourceSpec, word, type GeneratedMatch } from './helpers/generators.js';
import { RUNS, RUNS_HEAVY } from './helpers/propertyConfig.js';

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

  describe('Socrata', () => {
    // A city field with no locality city gives the sample no query, so it ends at once and has no limit to test.
    const socrataSpec: fc.Arbitrary<SourceSpec> = extendedSourceSpec.filter(
      (s) => s.dialect === 'socrata' && !(s.cityField !== undefined && s.locality.city === undefined),
    );
    const groupLimit = (spec: SourceSpec): number => spec.groupTimeoutMs ?? limitOf(spec);

    // Every call kind with the limit it must end at. Group reads use their own limit.
    const socrataCalls = (spec: SourceSpec, deps: Deps) => {
      const calls: Array<{ limit: number; run: () => Promise<{ kind: string; reason?: string }> }> = [
        { limit: limitOf(spec), run: () => queryCandidates(spec, '1=1', deps) },
        { limit: groupLimit(spec), run: () => queryPartGroups(spec, deps) },
        { limit: limitOf(spec), run: () => queryCount(spec, undefined, deps) },
        { limit: limitOf(spec), run: () => queryAddressAt(spec, 0, deps) },
        { limit: limitOf(spec), run: () => queryLayerEditDate(spec, deps) },
      ];
      if (spec.wholeLine) calls.push({ limit: groupLimit(spec), run: () => queryGroupedCounts(spec, deps) });
      return calls;
    };

    it('Property 10: each Socrata call times out at its own limit', async () => {
      // Feature: socrata-nys, Property 10: Each call times out at its own limit
      // **Validates: Requirements 2.8, 18.8, 19.1**
      await fc.assert(
        fc.asyncProperty(socrataSpec, async (spec) => {
          for (const { limit, run } of socrataCalls(spec, neverSettles)) {
            const settled = await expectLimit(limit, run);
            expect(settled).toEqual({ status: 'fulfilled', value: { kind: 'failed', reason: 'timeout' } });
          }
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    it('Property 11: HTTP 400 and a bad reply shape give a named failure for every Socrata call', async () => {
      // Feature: socrata-nys, Property 11: A fault ends in a non-answer with no class
      // **Validates: Requirements 11.9, 19.3**
      const replies: Array<{ scripted: Scripted; reason: string }> = [
        { scripted: { status: 400, json: { error: true, message: 'query.soql.no-such-column' } }, reason: 'http-status' },
        { scripted: { json: { error: true, message: 'not a list' } }, reason: 'bad-shape' },
        { scripted: { json: [1, 'text'] }, reason: 'bad-shape' },
      ];
      await fc.assert(
        fc.asyncProperty(socrataSpec, fc.constantFrom(...replies), async (spec, { scripted, reason }) => {
          const deps = createFakeFetch(() => scripted);
          for (const { run } of socrataCalls(spec, deps)) {
            const outcome = await run();
            // A bad shape on the record date read is a missing date, not a failure.
            if (reason === 'bad-shape' && !('reason' in outcome) && outcome.kind === 'value') continue;
            expect(outcome).toEqual({ kind: 'failed', reason });
          }
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    const nys = specFor('nys') as SourceSpec;
    const feedHost = new URL(nys.endpoint).host;
    type SocrataStage = 'candidates' | 'confirm' | 'record-date';
    const socrataStages: SocrataStage[] = ['candidates', 'confirm', 'record-date'];
    type FeedFault = 'timeout' | 'http-400' | 'bad-shape' | 'array-shape';

    const faultScript = (fault: FeedFault): Scripted => {
      if (fault === 'timeout') return { fault: 'timeout' };
      if (fault === 'http-400') return { status: 400, json: { error: true } };
      if (fault === 'bad-shape') return { json: { error: true } };
      return { json: [1] };
    };

    // Only the stage under test fails. Earlier calls answer at once.
    const socrataFetch = (stage: SocrataStage, fault: FeedFault, visitor: GeneratedMatch, typed: string, street: string): Deps => {
      const zip = visitor.addressComponents.zip;
      return createFakeFetch((url): Scripted | undefined => {
        if (url.host === GEOCODER_HOST) {
          const input = url.searchParams.get('address') ?? '';
          if (input === typed || stage !== 'confirm') return { json: { result: { addressMatches: [visitor] } } };
          return faultScript(fault);
        }
        if (url.host !== feedHost) return undefined;
        if (url.pathname.startsWith('/api/views/')) return stage === 'record-date' ? faultScript(fault) : { json: { rowsUpdatedAt: 1700000000 } };
        if (stage === 'candidates') return faultScript(fault);
        return { json: [{ [nys.addressField]: `${street} ROW`, zip_code: zip }] };
      });
    };

    it('Property 10 and 11: a Socrata lookup fault ends at its own limit, keeps no class, and keeps the answer when only the date fails', async () => {
      // Feature: socrata-nys, Property 10: Each call times out at its own limit
      // Feature: socrata-nys, Property 11: A fault ends in a non-answer with no class
      // **Validates: Requirements 2.8, 11.9, 18.8, 19.1, 19.3**
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...socrataStages),
          fc.constantFrom<FeedFault>('timeout', 'http-400', 'bad-shape', 'array-shape'),
          geocoderMatch,
          word,
          fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`),
          async (stage, fault, visitor, street, typed) => {
            const deps = socrataFetch(stage, fault, visitor, typed, street);
            const limit = stage === 'confirm' ? DEFAULT_MS : limitOf(nys);
            const settled =
              fault === 'timeout'
                ? await expectLimit(limit, () => lookup(nys, typed, deps))
                : ({ status: 'fulfilled', value: await lookup(nys, typed, deps) } as const);
            expect(settled.status).toBe('fulfilled');
            if (settled.status !== 'fulfilled') return;

            if (stage === 'record-date') {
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
  });});
