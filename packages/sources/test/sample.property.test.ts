// Does not cover output privacy (task 12.6), live Feed paging, or the script's usage text and exit code.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { parseCount, selectIndices, SAMPLE_STATES } from '../src/sample.js';
import { main } from '../scripts/sample.js';
import { createFakeFetch, type Fault } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Small seeded generator (mulberry32) so the same seed always gives the same draws.
function seededRandomInt(seed: number): (maxExclusive: number) => number {
  let state = seed >>> 0;
  return (maxExclusive: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(unit * maxExclusive);
  };
}

describe('sample index selection', () => {
  // Feature: core-slice, Property 17: Sample selection returns min(count, N) distinct in-range indexes
  // **Validates: Requirements 13.4, 13.5**
  it('Property 17: returns min(k, N) distinct in-range indexes, repeatable for one source', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 0, max: 0xffffffff }),
        (N, k, seed) => {
          const result = selectIndices(N, k, seededRandomInt(seed));
          expect(result).toHaveLength(Math.min(k, N));
          expect(new Set(result).size).toBe(result.length);
          for (const index of result) {
            expect(Number.isInteger(index)).toBe(true);
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(N);
          }
          expect(selectIndices(N, k, seededRandomInt(seed))).toEqual(result);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('sample count argument', () => {
  const inRange = fc.integer({ min: 1, max: 100 }).map(String);
  const nearMisses = fc.oneof(
    fc.integer({ min: 1, max: 100 }).map((n) => `+${n}`),
    fc.integer({ min: 1, max: 100 }).map((n) => `-${n}`),
    fc.integer({ min: 1, max: 100 }).map((n) => `${n}.0`),
    fc.integer({ min: 1, max: 100 }).map((n) => `0${n}`),
    fc.integer({ min: 1, max: 100 }).map((n) => ` ${n}`),
    fc.integer({ min: 1, max: 100 }).map((n) => `${n} `),
    fc.integer({ min: 1, max: 100 }).map((n) => `${n}\n`),
    fc.integer({ min: 101, max: 1_000_000 }).map(String),
    fc.constantFrom('0', '00', '', ' ', '1e2', '0x10', '१२', '１２'),
  );

  // Feature: core-slice, Property 19: Sample count argument validation
  // **Validates: Requirements 13.9**
  it('Property 19: accepts exactly plain decimal whole numbers from 1 to 100', () => {
    fc.assert(
      fc.property(fc.oneof(inRange, nearMisses, fc.string(), fc.string({ unit: 'binary' })), (arg) => {
        const expected = /^[1-9][0-9]*$/.test(arg) && Number(arg) <= 100;
        const result = parseCount(arg);
        if (expected) {
          expect(result).toBe(Number(arg));
        } else {
          expect(result).toBeNull();
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});

describe('sample output privacy', () => {
  // Every generated address ends in a UUID, so a leak cannot hide as a short coincidental substring.
  // The empty string is included separately and is skipped in the containment check.
  const address = fc.oneof(
    fc.constant(''),
    fc
      .tuple(fc.string({ unit: 'grapheme' }), fc.constantFrom(',', '"', "'", ', "', '\u00e9\u4e2d\ud83d\ude00', ''), fc.uuid())
      .map(([text, mark, id]) => `${text}${mark}${id}`),
  );
  const faults: readonly Fault[] = [
    'transport-error',
    'server-error',
    'malformed-json',
    'empty-body',
    'oversize-body',
    'throw',
  ];

  // Feature: core-slice, Property 18: Sample output and errors never contain a sampled address
  // **Validates: Requirements 13.7, 13.8, 13.10**
  it('Property 18: stdout and stderr never contain a sampled address, and the summary has seven state lines and a whole median', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(address, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.option(fc.record({ position: fc.integer({ min: 0, max: 30 }), fault: fc.constantFrom(...faults) }), {
          nil: undefined,
        }),
        async (addresses, k, seed, failure) => {
          const fake = createFakeFetch((url, call) => {
            if (failure !== undefined && call === failure.position) return { fault: failure.fault };
            if (url.searchParams.get('returnCountOnly') === 'true') return { json: { count: addresses.length } };
            const offset = url.searchParams.get('resultOffset');
            if (offset !== null) {
              const row = addresses[Number(offset)];
              const features = row === undefined ? [] : [{ attributes: { PROPERTYADDRESS: row } }];
              return { json: { features } };
            }
            // Geocoder: no match, so every lookup ends as address-not-found.
            return { json: { result: { addressMatches: [] } } };
          });

          const out: string[] = [];
          const err: string[] = [];
          const code = await main([String(k)], { out: (l) => out.push(l), err: (l) => err.push(l) }, {
            fetch: fake.fetch,
            randomInt: seededRandomInt(seed),
          });

          const printed = [...out, ...err].join('\n');
          for (const a of addresses) {
            if (a.length > 0) expect(printed).not.toContain(a);
          }
          // The Geocoder URL carries the address, which is why no URL may ever be printed.
          expect(printed).not.toMatch(/https?:/i);

          if (code === 0) {
            expect(err).toHaveLength(0);
            expect(out).toHaveLength(1);
            const lines = out[0]!.split('\n');
            expect(lines).toHaveLength(9);
            expect(lines[0]).toMatch(/^selected: \d+$/);
            SAMPLE_STATES.forEach((state, i) => {
              expect(lines[i + 1]).toMatch(new RegExp(`^${state}: \\d+$`));
            });
            expect(lines[8]).toMatch(/^median ms per lookup: \d+$/);
          } else {
            expect(code).toBe(1);
            expect(out).toHaveLength(0);
            expect(err).toHaveLength(1);
            expect(err[0]).toMatch(/^error: [a-z-]+$/);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
