// Covers the 15-minute field-list cache with an injected clock and a scripted fetch.
// Does not cover the fingerprint comparison, the routes that call the cache, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cachedFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const detroit = specFor('detroit') as SourceSpec;
const WINDOW_MS = 15 * 60 * 1000;
const FIELDS = [{ name: 'MATERIAL', type: 'esriFieldTypeString' }];

// The cache lives for the process, so every run uses a key no other run has used.
let counter = 0;
function freshSpec(): SourceSpec {
  counter += 1;
  return { ...detroit, key: `cachetest${counter}` };
}

function clockAt(start: number) {
  let now = start;
  return {
    now: () => new Date(now),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

// Feature: m8-fixes, Property 7: The field-list cache serves one read per 15-minute window
describe('Property 7: the field-list cache serves one read per 15-minute window', () => {
  // **Validates: Requirements 1.7**
  it('makes one request for any number of reads inside the window', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 60_000 }), { minLength: 1, maxLength: 12 }),
        async (gaps) => {
          const spec = freshSpec();
          const fake = createFakeFetch(() => ({ json: { fields: FIELDS } }));
          const clock = clockAt(1_700_000_000_000);
          const first = await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
          expect(first.kind).toBe('fields');
          for (const gap of gaps) {
            clock.advance(gap);
            const again = await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
            expect(again).toEqual(first);
          }
          expect(fake.calls()).toBe(1);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reads again once the window has passed', async () => {
    const spec = freshSpec();
    const fake = createFakeFetch(() => ({ json: { fields: FIELDS } }));
    const clock = clockAt(1_700_000_000_000);
    await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
    clock.advance(WINDOW_MS - 1);
    await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
    expect(fake.calls()).toBe(1);
    clock.advance(2);
    await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
    expect(fake.calls()).toBe(2);
  });

  it('keeps one entry per source key', async () => {
    const a = freshSpec();
    const b = freshSpec();
    const fake = createFakeFetch(() => ({ json: { fields: FIELDS } }));
    const clock = clockAt(1_700_000_000_000);
    await cachedFieldList(a, { fetch: fake.fetch, now: clock.now });
    await cachedFieldList(b, { fetch: fake.fetch, now: clock.now });
    await cachedFieldList(a, { fetch: fake.fetch, now: clock.now });
    expect(fake.calls()).toBe(2);
  });

  it('never caches a failed read, so the next call reads again', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }), async (failures) => {
        const spec = freshSpec();
        const fake = createFakeFetch((_url, call) =>
          call < failures ? { fault: 'server-error' } : { json: { fields: FIELDS } },
        );
        const clock = clockAt(1_700_000_000_000);
        for (let i = 0; i < failures; i++) {
          const out = await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
          expect(out.kind).toBe('failed');
        }
        const ok = await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
        expect(ok.kind).toBe('fields');
        await cachedFieldList(spec, { fetch: fake.fetch, now: clock.now });
        expect(fake.calls()).toBe(failures + 1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
