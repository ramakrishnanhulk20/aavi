// This file does not cover failed network calls, bad replies or any non-answer other than the one a thrown
// error gives. It only checks that an error thrown inside a Matcher step becomes source-unavailable.
// Response bodies are read from the recorded fixtures on disk. The typed address is read from a
// recorded Geocoder reply, so no street address is written in this file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Each wrapper calls the real function unless the run asked it to throw.
const inject = vi.hoisted(() => ({
  at: null as string | null,
  calls: {} as Record<string, number>,
}));

function wrap<F extends (...args: any[]) => any>(name: string, real: F): F {
  return ((...args: Parameters<F>) => {
    inject.calls[name] = (inject.calls[name] ?? 0) + 1;
    if (inject.at === name) throw new Error('injected');
    return real(...args);
  }) as F;
}

vi.mock('../src/spec.js', async (original) => {
  const real = await original<typeof import('../src/spec.js')>();
  return { ...real, assertValidSpec: wrap('assertValidSpec', real.assertValidSpec) };
});
vi.mock('../src/geocode.js', async (original) => {
  const real = await original<typeof import('../src/geocode.js')>();
  return { ...real, geocode: wrap('geocode', real.geocode) };
});
vi.mock('../src/address.js', async (original) => {
  const real = await original<typeof import('../src/address.js')>();
  return { ...real, splitMatched: wrap('splitMatched', real.splitMatched) };
});
vi.mock('../src/where.js', async (original) => {
  const real = await original<typeof import('../src/where.js')>();
  return { ...real, buildCandidateWhere: wrap('buildCandidateWhere', real.buildCandidateWhere) };
});
vi.mock('../src/feed.js', async (original) => {
  const real = await original<typeof import('../src/feed.js')>();
  return {
    ...real,
    queryCandidates: wrap('queryCandidates', real.queryCandidates),
    readFeedReply: wrap('readFeedReply', real.readFeedReply),
  };
});
vi.mock('../src/confirm.js', async (original) => {
  const real = await original<typeof import('../src/confirm.js')>();
  return {
    ...real,
    confirmCandidates: wrap('confirmCandidates', real.confirmCandidates),
    unconfirmedIsMoreSevere: wrap('unconfirmedIsMoreSevere', real.unconfirmedIsMoreSevere),
  };
});

import { matchAddress } from '../src/lookup.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;

function fixture(name: string): any {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

const geocodeReply = fixture('geocode-2-woodward.json');
const candidateReply = fixture('geocode-candidate-1-2-woodward.json');
const feedReply = fixture('feed-candidates-2-woodward.json');
const typed: string = geocodeReply.result.input.address.address;
const matchedAddress: string = geocodeReply.result.addressMatches[0].matchedAddress;

const steps = [
  'assertValidSpec',
  'geocode',
  'splitMatched',
  'buildCandidateWhere',
  'queryCandidates',
  'readFeedReply',
  'confirmCandidates',
  'unconfirmedIsMoreSevere',
] as const;

// One row, so the run reaches every step when nothing throws earlier.
async function run() {
  const features = feedReply.features as unknown[];
  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      return { json: asked === typed ? geocodeReply : candidateReply };
    }
    if (url.host === FEED_HOST) return { json: { ...feedReply, features: features.slice(0, 1) } };
    return undefined;
  });
  return matchAddress(spec, typed, { fetch: fake.fetch });
}

describe('matchAddress throws', () => {
  afterEach(() => {
    inject.at = null;
    inject.calls = {};
  });

  it('with nothing thrown, the run reaches every step and matches', async () => {
    const result = await run();
    expect(result.state).toBe('matched');
    for (const name of steps) expect(inject.calls[name]).toBeGreaterThan(0);
  });

  // Feature: address-match, Property 3: A thrown error inside any Matcher step becomes source-unavailable
  // **Validates: Requirements 1.7**
  it('Property 3: a throw inside any step gives a class-free source-unavailable', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...steps), async (name) => {
        inject.at = name;
        inject.calls = {};
        try {
          const result = await run();

          expect(inject.calls[name]).toBeGreaterThan(0);
          expect(result).toEqual({ state: 'source-unavailable' });
          expect(Object.getOwnPropertyNames(result)).toEqual(['state']);
          expect(JSON.stringify(result)).not.toContain(matchedAddress);
        } finally {
          inject.at = null;
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
