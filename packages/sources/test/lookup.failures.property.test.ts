// This file does not cover successful answers. It only checks what lookup returns when a step fails:
// a failed network call, or an exception thrown inside a step that makes no call (the address split,
// the where builder, the feed reader, the candidate check and the answer builder).
// Response bodies are read from the recorded fixtures on disk. The typed address is read from a
// recorded Geocoder reply, so no street address is written in this file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Each wrapper calls the real function unless the run asked it to throw.
// `extra` lists rows the replaced feed read adds to a good reply, so a row that cannot be classified
// reaches the classifier.
const inject = vi.hoisted(() => ({
  at: null as string | null,
  calls: {} as Record<string, number>,
  extra: null as { at: number; rows: unknown[] } | null,
}));

vi.mock('../src/address.js', async (original) => {
  const real = await original<typeof import('../src/address.js')>();
  return {
    ...real,
    splitMatched: (...args: Parameters<typeof real.splitMatched>) => {
      inject.calls.splitMatched = (inject.calls.splitMatched ?? 0) + 1;
      if (inject.at === 'splitMatched') throw new Error('injected');
      return real.splitMatched(...args);
    },
  };
});
vi.mock('../src/where.js', async (original) => {
  const real = await original<typeof import('../src/where.js')>();
  return {
    ...real,
    buildCandidateWhere: (...args: Parameters<typeof real.buildCandidateWhere>) => {
      inject.calls.buildCandidateWhere = (inject.calls.buildCandidateWhere ?? 0) + 1;
      if (inject.at === 'buildCandidateWhere') throw new Error('injected');
      return real.buildCandidateWhere(...args);
    },
  };
});
vi.mock('../src/feed.js', async (original) => {
  const real = await original<typeof import('../src/feed.js')>();
  return {
    ...real,
    readFeedReply: (...args: Parameters<typeof real.readFeedReply>) => {
      inject.calls.readFeedReply = (inject.calls.readFeedReply ?? 0) + 1;
      if (inject.at === 'readFeedReply') throw new Error('injected');
      const outcome = real.readFeedReply(...args);
      if (inject.extra !== null && outcome.kind === 'rows') {
        const rows = [...outcome.rows];
        rows.splice(Math.min(inject.extra.at, rows.length), 0, ...(inject.extra.rows as typeof rows));
        return { kind: 'rows', rows };
      }
      return outcome;
    },
  };
});
vi.mock('../src/confirm.js', async (original) => {
  const real = await original<typeof import('../src/confirm.js')>();
  return {
    ...real,
    confirmCandidates: (...args: Parameters<typeof real.confirmCandidates>) => {
      inject.calls.confirmCandidates = (inject.calls.confirmCandidates ?? 0) + 1;
      if (inject.at === 'confirmCandidates') throw new Error('injected');
      return real.confirmCandidates(...args);
    },
  };
});
vi.mock('../src/answer.js', async (original) => {
  const real = await original<typeof import('../src/answer.js')>();
  return {
    ...real,
    buildAnswer: (...args: Parameters<typeof real.buildAnswer>) => {
      inject.calls.buildAnswer = (inject.calls.buildAnswer ?? 0) + 1;
      if (inject.at === 'buildAnswer') throw new Error('injected');
      return real.buildAnswer(...args);
    },
  };
});

import { lookup } from '../src/lookup.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Fault, type Scripted } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;

const STATES = [
  'address-not-found',
  'more-than-one-address',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
];

function fixture(name: string): any {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

const geocodeReply = fixture('geocode-2-woodward.json');
const candidateReply = fixture('geocode-candidate-1-2-woodward.json');
const feedReply = fixture('feed-candidates-2-woodward.json');
const typed: string = geocodeReply.result.input.address.address;
const matchedAddress: string = geocodeReply.result.addressMatches[0].matchedAddress;

type Step = 'geocode' | 'feed' | 'candidate' | 'none';
const quietSteps = ['splitMatched', 'buildCandidateWhere', 'readFeedReply', 'confirmCandidates', 'buildAnswer'] as const;
type Kind = Fault | 'bad-shape' | 'feed-error-object';

const faultKinds: Kind[] = [
  'transport-error',
  'timeout',
  'server-error',
  'malformed-json',
  'empty-body',
  'oversize-body',
  'certificate-error',
  'throw',
  'bad-shape',
];

function failure(kind: Kind, step: Step): Scripted {
  if (kind === 'feed-error-object') return { json: { error: { code: 400, message: 'Invalid query', details: [] } } };
  if (kind === 'bad-shape') return { json: step === 'geocode' || step === 'candidate' ? { result: {} } : { features: 'none' } };
  return { fault: kind };
}

// Rows come from the recorded Feed reply, repeated or cut to the wanted length.
function feedWithRows(count: number): unknown {
  const features = feedReply.features as unknown[];
  return { ...feedReply, features: Array.from({ length: count }, (_, i) => features[i % features.length]) };
}

async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const tracked = promise.finally(() => {
    done = true;
  });
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return tracked;
}

interface Run {
  result: unknown;
  candidateStarts: number;
  startedAfterFailure: number;
}

async function runWith(step: Step, kind: Kind, rowCount: number, at: number): Promise<Run> {
  let candidateStarts = 0;
  let startedAfterFailure = 0;
  let failureSettled = false;

  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      if (asked === typed) return step === 'geocode' ? failure(kind, step) : { json: geocodeReply };
      const n = candidateStarts++;
      if (failureSettled) startedAfterFailure++;
      return step === 'candidate' && n === at ? failure(kind, step) : { json: candidateReply };
    }
    if (url.host === FEED_HOST) return step === 'feed' ? failure(kind, step) : { json: feedWithRows(rowCount) };
    return undefined;
  });

  // The wrapper notes when a failed candidate call has finished, so a later start can be caught.
  let candidateSeen = 0;
  const transport: typeof fetch = async (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isCandidate = new URL(href).host === GEOCODER_HOST && new URL(href).searchParams.get('address') !== typed;
    const mine = isCandidate ? candidateSeen++ : -1;
    try {
      return await fake.fetch(input, init);
    } finally {
      if (isCandidate && mine === at && step === 'candidate') failureSettled = true;
    }
  };

  const result = await settle(lookup(spec, typed, { fetch: transport }));
  return { result, candidateStarts, startedAfterFailure };
}

const stepArb = fc.constantFrom<'geocode' | 'feed' | 'candidate'>('geocode', 'feed', 'candidate');
const kindArb = (step: Step) =>
  fc.constantFrom<Kind>(...faultKinds, ...(step === 'feed' ? (['feed-error-object'] as Kind[]) : []));

describe('lookup failures', () => {
  afterEach(() => {
    vi.useRealTimers();
    inject.at = null;
    inject.calls = {};
    inject.extra = null;
  });

  // Feature: core-slice, Property 8: Any injected failure at any lookup step gives a non-answer with no class
  // **Validates: Requirements 6.7, 6.8, 7.6, 7.7, 8.6, 9.8, 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.11, 15.3**
  it('Property 8: injected failure at each lookup step gives a class-free non-answer', async () => {
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(
        stepArb.chain((step) => fc.tuple(fc.constant(step), kindArb(step))),
        fc.integer({ min: 1, max: 5 }),
        fc.nat(4),
        async ([step, kind], rowCount, rawAt) => {
          const at = rawAt % rowCount;
          const { result, candidateStarts, startedAfterFailure } = await runWith(step, kind, rowCount, at);

          expect(Object.keys(result as object)).toEqual(['state']);
          expect(Object.getOwnPropertyNames(result as object)).toEqual(['state']);
          const state = (result as { state: string }).state;
          expect(STATES).toContain(state);
          expect(state).toBe('source-unavailable');
          expect('class' in (result as object)).toBe(false);

          // Nothing from the earlier steps may ride along with the failure.
          const text = JSON.stringify(result);
          expect(text).not.toContain(matchedAddress);
          expect(text).not.toContain('Lead Status Unknown');
          expect(text).not.toContain('recordCount');

          if (step === 'geocode' || step === 'feed') expect(candidateStarts).toBe(0);
          expect(candidateStarts).toBeLessThanOrEqual(rowCount);
          expect(startedAfterFailure).toBe(0);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: core-slice, Property 8: Any injected failure at any lookup step gives a non-answer with no class
  // **Validates: Requirements 10.3, 10.4, 10.7, 15.3**
  it('Property 8: an exception inside a step that makes no call gives a class-free non-answer', async () => {
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...quietSteps), async (name) => {
        inject.at = name;
        inject.calls = {};
        try {
          // One row, so the run reaches the answer builder when nothing throws earlier.
          const { result } = await runWith('none', 'throw', 1, 0);

          expect(inject.calls[name]).toBeGreaterThan(0);
          expect(Object.keys(result as object)).toEqual(['state']);
          expect(Object.getOwnPropertyNames(result as object)).toEqual(['state']);
          expect((result as { state: string }).state).toBe('source-unavailable');
          expect('class' in (result as object)).toBe(false);

          const text = JSON.stringify(result);
          expect(text).not.toContain(matchedAddress);
          expect(text).not.toContain('Lead Status Unknown');
          expect(text).not.toContain('recordCount');
        } finally {
          inject.at = null;
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: classifier, Property 12: A failure inside classification gives a named non-answer
  // **Validates: Requirements 6.7**
  it('Property 12: a row that cannot be classified gives a class-free source-unavailable', async () => {
    vi.useFakeTimers();
    // The good row is kept. Each injected row has no address, so it is unconfirmed, and the
    // severity check then has to classify it.
    const unclassifiable = fc.oneof(
      fc.constant(null),
      fc.constant(undefined),
      fc.integer(),
      fc.string(),
      fc.boolean(),
      fc.array(fc.anything(), { maxLength: 3 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(unclassifiable, { minLength: 1, maxLength: 3 }),
        fc.nat(3),
        async (rows, position) => {
          inject.extra = { at: position, rows };
          try {
            const { result } = await runWith('none', 'throw', 1, 0);

            expect(Object.keys(result as object)).toEqual(['state']);
            expect(Object.getOwnPropertyNames(result as object)).toEqual(['state']);
            expect((result as { state: string }).state).toBe('source-unavailable');
            expect('class' in (result as object)).toBe(false);

            const text = JSON.stringify(result);
            expect(text).not.toContain(matchedAddress);
            expect(text).not.toContain('Lead Status Unknown');
          } finally {
            inject.extra = null;
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: source-shapes, Property 22: A failure is a non-answer with no class
  // **Validates: Requirements 6.4, 6.5, 6.7, 6.8, 7.6, 12.13, 13.5**
  it('Property 22: a failed layer read keeps the answer with asOf set to date unavailable', async () => {
    vi.useFakeTimers();
    const layerSpec = { ...spec, asOf: { kind: 'layer-edit' as const } };
    const layerPath = new URL(layerSpec.endpoint).pathname;
    const editMs = Date.UTC(2024, 4, 17, 12);

    async function runLayer(layer: Scripted) {
      const fake = createFakeFetch((url): Scripted | undefined => {
        if (url.host === GEOCODER_HOST) {
          const asked = url.searchParams.get('address') ?? '';
          return { json: asked === typed ? geocodeReply : candidateReply };
        }
        if (url.host === FEED_HOST) return url.pathname === layerPath ? layer : { json: feedWithRows(1) };
        return undefined;
      });
      const result = await settle(lookup(layerSpec, typed, { fetch: fake.fetch }));
      const layerReads = fake.urls.filter((u) => new URL(u).pathname === layerPath).length;
      return { result, layerReads };
    }

    const good = await runLayer({ json: { editingInfo: { dataLastEditDate: editMs } } });
    expect(good.result).toMatchObject({ state: 'answer', asOf: { date: '2024-05-17', basis: 'layer last edited' } });
    expect(good.layerReads).toBe(1);

    const layerFaults: Kind[] = faultKinds.filter((k) => k !== 'bad-shape');
    await fc.assert(
      fc.asyncProperty(fc.constantFrom<Kind>(...layerFaults, 'feed-error-object'), async (kind) => {
        const { result, layerReads } = await runLayer(failure(kind, 'feed'));
        expect(layerReads).toBe(1);
        expect(result).toEqual({ ...(good.result as object), asOf: 'date unavailable' });
        expect((result as { state: string }).state).toBe('answer');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: source-shapes, Property 22: A failure is a non-answer with no class
  // **Validates: Requirements 6.4, 6.5, 6.7, 6.8, 7.6, 12.13, 13.5**
  it('Property 22: a failure before the answer makes no layer read and carries only state', async () => {
    vi.useFakeTimers();
    const layerSpec = { ...spec, asOf: { kind: 'layer-edit' as const } };
    const layerPath = new URL(layerSpec.endpoint).pathname;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom<Kind>(...faultKinds), async (kind) => {
        const fake = createFakeFetch((url): Scripted | undefined => {
          if (url.host === GEOCODER_HOST) return { json: geocodeReply };
          if (url.host === FEED_HOST) return url.pathname === layerPath ? { json: {} } : failure(kind, 'feed');
          return undefined;
        });
        const result = await settle(lookup(layerSpec, typed, { fetch: fake.fetch }));
        expect(result).toEqual({ state: 'source-unavailable' });
        expect(Object.getOwnPropertyNames(result)).toEqual(['state']);
        expect(fake.urls.filter((u) => new URL(u).pathname === layerPath)).toHaveLength(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a candidate failure at the first call leaves no later answer', async () => {
    vi.useFakeTimers();
    const { result } = await runWith('candidate', 'server-error', 5, 0);
    expect(result).toEqual({ state: 'source-unavailable' });
  });
});
