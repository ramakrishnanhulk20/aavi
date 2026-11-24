// Does not cover timeouts or size limits (see net.test.ts).
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { guardedFetch, MAX_REDIRECTS } from '../src/net.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const HOST = 'feed.example.test';

type Hop = 'same' | 'other-host' | 'other-port' | 'http';

function locationFor(hop: Hop, next: number): string {
  switch (hop) {
    case 'same':
      return `https://${HOST}/p${next}`;
    case 'other-host':
      return `https://elsewhere.example.test/p${next}`;
    case 'other-port':
      return `https://${HOST}:8443/p${next}`;
    case 'http':
      return `http://${HOST}/p${next}`;
  }
}

describe('redirects', () => {
  // Feature: core-slice, Property 12: Redirects obey the host and hop rules
  // **Validates: Requirements 11.7, 11.8, 11.9, 11.10**
  it('Property 12: redirects obey the host and hop rules', async () => {
    const hopArb = fc.constantFrom<Hop>('same', 'same', 'same', 'other-host', 'other-port', 'http');
    await fc.assert(
      fc.asyncProperty(fc.array(hopArb, { minLength: 0, maxLength: 6 }), async (hops) => {
        const fake = createFakeFetch((url) => {
          const match = /^\/p(\d+)$/.exec(url.pathname);
          if (url.host !== HOST || match === null) return undefined;
          const i = Number(match[1]);
          if (i < hops.length) return { redirectTo: locationFor(hops[i]!, i + 1) };
          return { json: { done: true } };
        });

        const result = await guardedFetch(`https://${HOST}/p0`, { fetch: fake.fetch });

        // Walk the chain the way the rule is written: a bad target is refused before
        // the hop limit is looked at.
        let expected: { ok: true } | { ok: false; reason: string } = { ok: true };
        let followed = 0;
        for (let i = 0; i < hops.length; i += 1) {
          const hop = hops[i]!;
          if (hop !== 'same') {
            expected = { ok: false, reason: hop === 'http' ? 'scheme' : 'redirect-host' };
            break;
          }
          if (i >= MAX_REDIRECTS) {
            expected = { ok: false, reason: 'redirect-limit' };
            break;
          }
          followed += 1;
        }

        expect(result.ok).toBe(expected.ok);
        if (expected.ok) {
          expect(result).toEqual({ ok: true, text: JSON.stringify({ done: true }) });
        } else {
          expect(result).toEqual({ ok: false, reason: expected.reason });
        }

        // Only same-host https URLs are ever requested.
        expect(fake.calls()).toBe(followed + 1);
        for (const u of fake.urls) {
          const parsed = new URL(u);
          expect(parsed.protocol).toBe('https:');
          expect(parsed.host).toBe(HOST);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: core-slice, Property 13: Non-https URLs are refused before any transport call
  // **Validates: Requirements 11.1, 11.2**
  it('Property 13: non-https URLs are refused with zero transport calls', async () => {
    const isHttps = (s: string): boolean => {
      try {
        return new URL(s).protocol === 'https:';
      } catch {
        return false;
      }
    };
    const scheme = fc.constantFrom('http', 'ftp', 'file', 'ws', 'wss', 'data', 'javascript', 'HTTP', 'httpss', '');
    const urlArb = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc.webUrl().map((u) => u.replace(/^https?:/, 'http:')),
      fc.tuple(scheme, fc.domain(), fc.webPath()).map(([s, d, p]) => `${s}://${d}${p}`),
      fc.tuple(fc.domain(), fc.webPath()).map(([d, p]) => `//${d}${p}`),
      fc.tuple(fc.constantFrom('', ' ', '\n', '\t'), fc.domain()).map(([w, d]) => `${w}https//${d}`),
    ).filter((s) => !isHttps(s));

    await fc.assert(
      fc.asyncProperty(urlArb, async (url) => {
        const fake = createFakeFetch(() => ({ json: { reached: true } }));
        const result = await guardedFetch(url, { fetch: fake.fetch });
        expect(result).toEqual({ ok: false, reason: 'scheme' });
        expect(fake.calls()).toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('follows exactly three same-host redirects and refuses a fourth', async () => {
    const run = async (n: number) => {
      const fake = createFakeFetch((url) => {
        const i = Number(url.pathname.slice(2));
        return i < n ? { redirectTo: `/p${i + 1}` } : { json: [] };
      });
      return guardedFetch(`https://${HOST}/p0`, { fetch: fake.fetch });
    };
    expect((await run(3)).ok).toBe(true);
    expect(await run(4)).toEqual({ ok: false, reason: 'redirect-limit' });
  });
});
