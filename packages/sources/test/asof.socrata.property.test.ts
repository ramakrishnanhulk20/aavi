// Covers the Socrata dataset date read only. It does not cover the ArcGIS layer date or how the answer uses the date.
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { layerEditAsOf } from '../src/asof.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { extendedSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const SECONDS_MIN = 946_684_800;
const SECONDS_MAX = 4_102_444_800;

const socrataSpec: fc.Arbitrary<SourceSpec> = extendedSourceSpec.filter((s) => s.dialect === 'socrata');

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const zones = fc.constantFrom('UTC', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Asia/Kolkata', 'Pacific/Pago_Pago');

const wholeSeconds = fc.oneof(
  fc.integer({ min: SECONDS_MIN, max: SECONDS_MAX }),
  fc.constantFrom(SECONDS_MIN, SECONDS_MAX, SECONDS_MIN + 1, SECONDS_MAX - 1),
  // Instants within an hour of a UTC midnight, where a local-time read would land on the wrong day.
  fc
    .tuple(fc.integer({ min: 0, max: 36_500 }), fc.integer({ min: -3600, max: 3600 }))
    .map(([days, shift]) => Math.min(SECONDS_MAX, Math.max(SECONDS_MIN, SECONDS_MIN + days * 86_400 + shift))),
);

const badValue = fc.oneof(
  fc.integer({ min: -1_000_000, max: SECONDS_MIN - 1 }),
  fc.integer({ min: SECONDS_MAX + 1, max: Number.MAX_SAFE_INTEGER }),
  // Epoch milliseconds for the same instants.
  wholeSeconds.map((s) => s * 1000),
  fc.constantFrom(SECONDS_MIN - 1, SECONDS_MAX + 1, Number.NaN, Infinity, -Infinity, null, true, false),
  fc.double({ noInteger: true, noNaN: true, min: SECONDS_MIN, max: SECONDS_MAX }),
  wholeSeconds.map((s) => String(s)),
  wholeSeconds.map((s) => `${s}.5`),
  fc.constantFrom('1.5e9', '', 'x', '2024-03-05'),
  fc.string(),
  fc.constantFrom({}, []),
);

async function read(spec: SourceSpec, rowsUpdatedAt: unknown, present: boolean) {
  const seen: string[] = [];
  const fake = createFakeFetch((url) => {
    seen.push(url.pathname);
    return { json: present ? { rowsUpdatedAt } : {} };
  });
  const deps: Deps = {
    fetch: fake.fetch,
    now: () => {
      throw new Error('the clock was read');
    },
  };
  const result = await layerEditAsOf(spec, deps);
  return { result, seen };
}

describe('Property 16: the dataset date is the UTC day of its epoch seconds', () => {
  it('gives the UTC day of whole epoch seconds, in any time zone, without reading the clock', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, wholeSeconds, zones, async (spec, seconds, zone) => {
        process.env.TZ = zone;
        const { result, seen } = await read(spec, seconds, true);
        const day = new Date(seconds * 1000).toISOString().slice(0, 10);
        expect(result).toEqual({ date: day, basis: 'dataset last updated' });
        expect(seen).toHaveLength(1);
        expect(seen[0]).toMatch(/^\/api\/views\/.+\.json$/);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('gives date unavailable for every other value', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, badValue, zones, async (spec, value, zone) => {
        process.env.TZ = zone;
        const { result } = await read(spec, value, true);
        expect(result).toBe('date unavailable');
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('gives date unavailable when the field is missing', async () => {
    await fc.assert(
      fc.asyncProperty(socrataSpec, zones, async (spec, zone) => {
        process.env.TZ = zone;
        const { result } = await read(spec, undefined, false);
        expect(result).toBe('date unavailable');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts both bounds', async () => {
    const [spec] = fc.sample(socrataSpec, 1);
    expect((await read(spec!, SECONDS_MIN, true)).result).toEqual({ date: '2000-01-01', basis: 'dataset last updated' });
    expect((await read(spec!, SECONDS_MAX, true)).result).toEqual({ date: '2100-01-01', basis: 'dataset last updated' });
  });
});
