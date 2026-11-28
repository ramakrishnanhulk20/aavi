// Does not cover the main command's output order, the demo block, or the blocks of cities that do have a building.
// It calls one block directly with a fetch that records calls, and checks the result and the printed line.
// The building table is replaced by a copy that the test can remove entries from.
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runBlock } from '../scripts/prove.js';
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

describe('runBlock with a key missing from the building table', () => {
  it('reports no-building and makes no call', async () => {
    // Property 15. Validates: Requirements 8.4
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...KEYS),
        fc.subarray(KEYS),
        async (key, others) => {
          for (const k of [key, ...others]) delete table.live[k];
          const fake = createFakeFetch(() => ({ fault: 'server-error' }));
          const out: string[] = [];
          const err: string[] = [];
          const result = await runBlock(
            key,
            specs.get(key)!,
            { out: (l) => out.push(l), err: (l) => err.push(l) },
            { fetch: fake.fetch },
          );
          expect(result).toEqual({ key, pass: false, failureKind: 'no-building' });
          expect(out).toEqual([`${key}\tfail\tno-building`]);
          expect(err).toEqual([]);
          expect(fake.calls()).toBe(0);

          for (const k of Object.keys(table.live)) delete table.live[k];
          Object.assign(table.live, table.full);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('does not take a name inherited from Object as a building', async () => {
    // Property 15. Validates: Requirements 8.4
    const fake = createFakeFetch(() => ({ fault: 'server-error' }));
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const out: string[] = [];
      const result = await runBlock(
        name,
        specs.get(KEYS[0]!)!,
        { out: (l) => out.push(l), err: () => undefined },
        { fetch: fake.fetch },
      );
      expect(result).toEqual({ key: name, pass: false, failureKind: 'no-building' });
      expect(out).toEqual([`${name}\tfail\tno-building`]);
    }
    expect(fake.calls()).toBe(0);
  });
});
