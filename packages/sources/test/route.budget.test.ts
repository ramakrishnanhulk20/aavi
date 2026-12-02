// Does not cover how the combiner treats other failures, the per-request timeouts in net.ts, or the Census reply parser.
// The recorded fixtures have no geography layers yet, so this file adds them to a recorded Census reply in memory.
// The building is Buffalo City Hall. Time is fake, so the 25 second budget runs in no real time.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupAddress, TIME_BUDGET_MS } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { LookupResult, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { freshClock, liveSpec, withFieldList } from './helpers/fieldListStub.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const nysGeocode = fixture('nys/geocode.json');
const nysRowGeocode = fixture('nys/geocode-candidate-1.json');
const nysFeed: Record<string, unknown>[] = fixture('nys/feed-candidates.json');
const nysLayer = fixture('nys/layer.json');
const typed: string = nysGeocode.result.input.address.address;

const nys = liveSpec(specFor('nys') as SourceSpec);
const STATE_HOST = new URL(nys.endpoint).host;

function withGeographies() {
  const reply = structuredClone(nysGeocode);
  reply.result.addressMatches[0].geographies = {
    States: [{ STATE: '36' }],
    Counties: [{ GEOID: '36029' }],
    'Incorporated Places': [{ GEOID: '3611000' }],
  };
  return reply;
}

// The state spec allows 30 seconds per request, so a 60 second feed reply is still
// running when the 25 second budget ends.
function transport(feed: Partial<Scripted> = {}) {
  const census = withGeographies();
  return createFakeFetch(withFieldList(nys, (url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      return { json: url.searchParams.get('address') === typed ? census : nysRowGeocode };
    }
    if (url.host === STATE_HOST) {
      if (!url.pathname.startsWith('/resource/')) return { json: nysLayer };
      return { json: nysFeed, ...feed };
    }
    return undefined;
  }));
}

// Settles to the result and records whether it has settled yet.
function track(promise: Promise<LookupResult>) {
  const box: { settled: boolean; value?: LookupResult } = { settled: false };
  void promise.then((value) => {
    box.settled = true;
    box.value = value;
  });
  return box;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('the time budget', () => {
  it('is 25 seconds', () => {
    expect(TIME_BUDGET_MS).toBe(25_000);
  });

  it('gives source-unavailable for a candidate still running at 25 seconds, with the default budget', async () => {
    const net = transport({ latencyMs: 60_000 });
    const run = track(lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys] }));

    await vi.advanceTimersByTimeAsync(TIME_BUDGET_MS - 1);
    expect(run.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(run.settled).toBe(true);
    expect(run.value).toEqual({ state: 'source-unavailable' });
  });

  it('gives source-unavailable at an injected budget well before 25 seconds', async () => {
    const net = transport({ latencyMs: 60_000 });
    const run = track(lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys], budgetMs: 1_000 }));

    await vi.advanceTimersByTimeAsync(999);
    expect(run.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(run.value).toEqual({ state: 'source-unavailable' });
  });

  it('leaves no budget timer behind when the work finishes early', async () => {
    const net = transport();
    const result = await lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys] });
    expect(result.state).toBe('answer');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no budget timer behind after the budget ends the wait', async () => {
    const net = transport({ latencyMs: 60_000 });
    const run = track(lookupAddress({ address: typed }, { fetch: net.fetch, now: freshClock() }, { specList: [nys] }));
    await vi.advanceTimersByTimeAsync(TIME_BUDGET_MS);
    expect(run.settled).toBe(true);
    // Only the abandoned request's own timers remain. Once they run, nothing is left.
    await vi.runAllTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the answer path source files', () => {
  const TIMER_WORDS = /\b(setTimeout|setInterval|Date|performance|now|hrtime)\b/;
  for (const name of ['lookup.ts', 'confirm.ts', 'answer.ts']) {
    it(`${name} has no timer words`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), 'utf8');
      expect(text.match(TIMER_WORDS)).toBeNull();
    });
  }
});
