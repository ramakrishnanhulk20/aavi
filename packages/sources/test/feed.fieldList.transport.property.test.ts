// Covers queryFieldList passing each transport failure reason through unchanged, for all three dialects.
// Does not cover bad-shape (a reply that arrives but is the wrong shape), the success path, or any live city server.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryFieldList } from '../src/feed.js';
import type { FailReason } from '../src/net.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Route } from './helpers/fakeFetch.js';

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

const specs: SourceSpec[] = [specOf('detroit'), specOf('nys'), specOf('pittsburgh')];

interface Case {
  reason: FailReason;
  route: Route;
  tweak?: (spec: SourceSpec) => SourceSpec;
}

const cases: Case[] = [
  { reason: 'network', route: () => ({ fault: 'transport-error' }) },
  { reason: 'tls', route: () => ({ fault: 'certificate-error' }) },
  { reason: 'http-status', route: () => ({ fault: 'server-error' }) },
  { reason: 'bad-json', route: () => ({ fault: 'malformed-json' }) },
  { reason: 'bad-json', route: () => ({ fault: 'empty-body' }) },
  { reason: 'too-large', route: () => ({ fault: 'oversize-body' }) },
  { reason: 'timeout', route: () => ({ fault: 'timeout' }), tweak: (s) => ({ ...s, timeoutMs: 20 }) },
  { reason: 'redirect-host', route: () => ({ redirectTo: 'https://elsewhere.example.org/x' }) },
  { reason: 'redirect-limit', route: (url) => ({ redirectTo: `${url.origin}/again${url.search}` }) },
  {
    reason: 'scheme',
    route: () => ({ json: {} }),
    tweak: (s) => ({ ...s, endpoint: s.endpoint.replace(/^https:/, 'http:') }),
  },
];

describe('Property 34: a transport failure always passes its own reason through unchanged', () => {
  it('**Validates: Requirements 22.10**', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...cases), fc.constantFrom(...specs), async (c, base) => {
        const spec = c.tweak === undefined ? base : c.tweak(base);
        const fake = createFakeFetch(c.route);
        const out = await queryFieldList(spec, { fetch: fake.fetch });
        expect(out).toEqual({ kind: 'failed', reason: c.reason });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('covers every reason the guarded read can produce', () => {
    const covered = new Set(cases.map((c) => c.reason));
    const all: FailReason[] = [
      'scheme',
      'timeout',
      'too-large',
      'tls',
      'redirect-host',
      'redirect-limit',
      'http-status',
      'network',
      'bad-json',
    ];
    expect([...covered].sort()).toEqual([...all].sort());
  });
});
