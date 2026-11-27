// Does not cover the building table's contents, a source that is slow or answers, or the lines a passing block prints.
// Every server answers with a server error, so each block that does run ends in a failure and the check is about which sources make calls.
// The building table is replaced by a copy that the test can remove entries from.
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO } from '../scripts/buildings.js';
import { main } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const table = vi.hoisted(() => ({ live: {} as Record<string, unknown>, full: {} as Record<string, unknown> }));

vi.mock('../scripts/buildings.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../scripts/buildings.js')>();
  table.full = { ...real.BUILDINGS };
  table.live = { ...real.BUILDINGS };
  return { ...real, BUILDINGS: table.live };
});

const KEYS = Array.from(specs.keys());

afterEach(() => {
  for (const key of Object.keys(table.live)) delete table.live[key];
  Object.assign(table.live, table.full);
});

// Names the source a request belongs to. Hosts that several cities share are told apart by the first path segment.
function owner(url: URL): string | undefined {
  const same = KEYS.filter((k) => new URL(specs.get(k)!.endpoint).hostname === url.hostname);
  if (same.length <= 1) return same[0];
  const first = url.pathname.split('/')[1];
  return same.find((k) => new URL(specs.get(k)!.endpoint).pathname.split('/')[1] === first);
}

describe('prove with a building missing from the table', () => {
  it('fails that source alone with no call for it, and still runs the rest', async () => {
    // Property 14. Validates: Requirements 13.8
    await fc.assert(
      fc.asyncProperty(
        fc.subarray(KEYS, { minLength: 1 }),
        async (removed) => {
          for (const key of removed) delete table.live[key];
          const owners: Array<string | undefined> = [];
          const fake = createFakeFetch((url) => {
            owners.push(owner(url));
            return { fault: 'server-error' };
          });
          const out: string[] = [];
          const err: string[] = [];
          const code = await main([], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });

          for (const key of KEYS) {
            const gone = removed.includes(key);
            expect(out.includes(`${key}\tfail\tno-building`)).toBe(gone);
            expect(out).toContain(`${key}\tfail`);
            expect(owners.includes(key)).toBe(!gone);
          }
          expect(out.at(-1)).toBe('m3: fail');
          expect(code).toBe(1);
          expect(err).toEqual([]);

          for (const key of Object.keys(table.live)) delete table.live[key];
          Object.assign(table.live, table.full);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('makes no call for any source when every building is missing, and the demo block still runs', async () => {
    for (const key of KEYS) delete table.live[key];
    const fake = createFakeFetch(() => ({ fault: 'server-error' }));
    const out: string[] = [];
    const code = await main([], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake.fetch });
    // The demo block reads DEMO, not the building table, so its two Geocoder calls are the only calls made.
    expect(fake.calls()).toBe(DEMO.length);
    for (const raw of fake.urls) expect(new URL(raw).hostname).toBe('geocoding.geo.census.gov');
    expect(out.filter((l) => /^demo \d+\tfail\tnon-answer$/.test(l))).toHaveLength(DEMO.length);
    expect(out.at(-2)).toBe('demo: fail');
    expect(out.filter((l) => l.endsWith('\tfail\tno-building'))).toHaveLength(KEYS.length);
    expect(out.at(-1)).toBe('m3: fail');
    expect(code).toBe(1);
  });
});
