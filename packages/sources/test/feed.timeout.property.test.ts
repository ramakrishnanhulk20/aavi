// Does not cover the transport's size cap, redirects or error codes, or a stalled response body.
// Time is fake and the transport never settles, so no test waits for a real timeout.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  filterStyleFor,
  querySampleSpace,
  queryAddressAt,
  queryCandidates,
  queryCount,
  queryGroupedCounts,
  queryLayerEditDate,
  queryPartGroups,
} from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { buildSampleWhere } from '../src/where.js';
import { ckanSourceSpec, extendedSourceSpec, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const DEFAULT_MS = 10_000;

// A transport whose promise never settles and ignores the abort signal.
const neverSettles: Deps = { fetch: (() => new Promise<Response>(() => {})) as typeof fetch };

const ownLimit = (spec: SourceSpec): number => spec.timeoutMs ?? DEFAULT_MS;
const groupLimit = (spec: SourceSpec): number => spec.groupTimeoutMs ?? ownLimit(spec);

// The call must still be pending one millisecond before its limit and finished at it.
async function expectLimit<T>(limit: number, run: () => Promise<T>): Promise<T> {
  let finished = false;
  const result = run().finally(() => {
    finished = true;
  });
  result.catch(() => {});
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(finished).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(finished).toBe(true);
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('per-request timeouts', () => {
  it('Property 20: grouped queries use groupTimeoutMs when declared', async () => {
    // Feature: socrata-nys, Property 20: Each request uses its own timeout
    // **Validates: Requirements 11.4, 11.5, 11.6, 11.7, 18.7, 18.8**
    await fc.assert(
      fc.asyncProperty(extendedSourceSpec, async (spec) => {
        const limit = groupLimit(spec);
        const calls: Array<() => Promise<unknown>> = [() => queryPartGroups(spec, neverSettles)];
        if (spec.wholeLine) calls.push(() => queryGroupedCounts(spec, neverSettles));
        for (const call of calls) {
          expect(await expectLimit(limit, call)).toEqual({ kind: 'failed', reason: 'timeout' });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 20: lookups, counts, sample reads and the record date read never use groupTimeoutMs', async () => {
    // Feature: socrata-nys, Property 20: Each request uses its own timeout
    // **Validates: Requirements 11.4, 11.5, 11.6, 11.7, 18.7, 18.8**
    await fc.assert(
      fc.asyncProperty(extendedSourceSpec, async (spec) => {
        const limit = ownLimit(spec);
        const calls: Array<() => Promise<unknown>> = [
          () => queryCandidates(spec, '1=1', neverSettles),
          () => queryCount(spec, undefined, neverSettles),
          () => queryLayerEditDate(spec, neverSettles),
        ];
        // A spec with no sample filter returns an error before any request, so it has no timeout to check.
        if (buildSampleWhere(spec) !== null) calls.push(() => queryAddressAt(spec, 0, neverSettles));
        for (const call of calls) {
          expect(await expectLimit(limit, call)).toEqual({ kind: 'failed', reason: 'timeout' });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: a grouped CKAN request uses groupTimeoutMs, else timeoutMs, else 10000', async () => {
    // Feature: ckan-pittsburgh, Property 21: Each CKAN request uses its own timeout
    // **Validates: Requirements 9.10, 10.9, 19.11**
    await fc.assert(
      fc.asyncProperty(ckanSourceSpec, async (spec) => {
        const limit = groupLimit(spec);
        const calls: Array<() => Promise<unknown>> = [() => queryPartGroups(spec, neverSettles)];
        if (spec.wholeLine) calls.push(() => queryGroupedCounts(spec, neverSettles));
        for (const call of calls) {
          expect(await expectLimit(limit, call)).toEqual({ kind: 'failed', reason: 'timeout' });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: every other CKAN request, range included, uses timeoutMs and never groupTimeoutMs', async () => {
    // Feature: ckan-pittsburgh, Property 21: Each CKAN request uses its own timeout
    // **Validates: Requirements 9.10, 10.9, 19.11**
    await fc.assert(
      fc.asyncProperty(ckanSourceSpec, async (spec) => {
        const limit = ownLimit(spec);
        const calls: Array<() => Promise<unknown>> = [
          () => queryCandidates(spec, '1=1', neverSettles),
          () => queryCount(spec, undefined, neverSettles),
          () => queryLayerEditDate(spec, neverSettles),
        ];
        // A spec with no sample filter returns an error before any request, so it has no timeout to check.
        if (buildSampleWhere(spec, filterStyleFor(spec)) !== null) {
          calls.push(
            () => querySampleSpace(spec, neverSettles),
            () => queryAddressAt(spec, 0, neverSettles, { size: 1, first: 0 }),
          );
        }
        for (const call of calls) {
          expect(await expectLimit(limit, call)).toEqual({ kind: 'failed', reason: 'timeout' });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 20: each Geocoder call times out at 10000', async () => {
    // Feature: socrata-nys, Property 20: Each request uses its own timeout
    // **Validates: Requirements 11.4, 11.5, 11.6, 11.7, 18.7, 18.8**
    await fc.assert(
      fc.asyncProperty(word, async (text) => {
        expect(await expectLimit(DEFAULT_MS, () => geocode(text, neverSettles))).toEqual({
          ok: false,
          reason: 'timeout',
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
