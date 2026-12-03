// Does not cover the live servers, the census and count steps of a block, an answer after a confirmation, or the compiled script.
// Only the Geocoder is scripted. Every line is built from the building's own parts, so no street address is written as one literal.
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { BUILDINGS, DEMO, buildingAddress } from '../scripts/buildings.js';
import type { Building } from '../scripts/buildings.js';
import { lookupWithConfirm, runBlock, runDemo } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function spec(key: string): SourceSpec {
  const found = specs.get(key);
  if (found === undefined) throw new Error(`no spec: ${key}`);
  return found;
}

function normalized(address: string): string {
  return address.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

function match(matchedAddress: string) {
  return { matchedAddress, addressComponents: { zip: '00000' } };
}

function geocodeOnly(building: Building, first: unknown[]) {
  const typed = normalized(buildingAddress(building));
  return createFakeFetch((url) => {
    if (url.hostname !== 'geocoding.geo.census.gov') return undefined;
    const input = normalized(url.searchParams.get('address') ?? '');
    return { json: { result: { addressMatches: input === typed ? first : [] } } };
  });
}

function typedCount(fake: { urls: string[] }): number {
  return fake.urls.filter((u) => new URL(u).hostname === 'geocoding.geo.census.gov').length;
}

const ENTRIES: Building[] = [...Object.values(BUILDINGS), ...DEMO];
const ENTRY_KEYS = Object.keys(BUILDINGS);
const TAG = fc.string({ unit: fc.constantFrom('q', 'v', 'x'), minLength: 1, maxLength: 6 });
const CASE = fc.constantFrom<(s: string) => string>((s) => s, (s) => s.toLowerCase(), (s) => s.toUpperCase());

function withWord(b: Building, tag: string, fold: (s: string) => string): string {
  return `${b.number} ${fold(b.word)}${tag} ST, ${b.tail}`;
}

function withoutWord(b: Building, tag: string): string {
  return `${b.number} QQ${tag} ST, ${b.tail}`;
}

describe('proof confirmation property', () => {
  it('confirms a single choice only when it holds the check word, whatever its case', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ENTRIES), TAG, CASE, fc.boolean(), async (building, tag, fold, holds) => {
        const choice = holds ? withWord(building, tag, fold) : withoutWord(building, tag);
        const fake = geocodeOnly(building, [match(choice)]);
        const out: string[] = [];
        const result = await lookupWithConfirm(spec('detroit'), building, { fetch: fake.fetch }, (l) => out.push(l));

        if (holds) {
          expect(out).toEqual([`confirmed: ${JSON.stringify(choice)}`]);
          expect(typedCount(fake)).toBe(2);
          expect(result).not.toBe('confirm-failed');
        } else {
          expect(out).toEqual([]);
          expect(typedCount(fake)).toBe(1);
          expect(result).toBe('confirm-failed');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('fails on any Choices_Result and picks nothing, even when every choice holds the check word', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ENTRIES), fc.uniqueArray(TAG, { minLength: 2, maxLength: 5 }), async (building, tags) => {
        const fake = geocodeOnly(building, tags.map((t) => match(withWord(building, t, (s) => s))));
        const out: string[] = [];
        const result = await lookupWithConfirm(spec('detroit'), building, { fetch: fake.fetch }, (l) => out.push(l));

        expect(result).toBe('confirm-failed');
        expect(out).toEqual([]);
        expect(typedCount(fake)).toBe(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never throws past the confirmation step, and a block ends in a fixed failure kind', async () => {
    const fixed = new Set(['confirm-failed', 'non-answer', 'unexpected', 'no-building']);
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...ENTRY_KEYS),
        TAG,
        fc.constantFrom('rejects', 'throws', 'bad-body'),
        async (key, tag, mode) => {
          const building = BUILDINGS[key] as Building;
          const secret = withoutWord(building, tag);
          const fetchStep = (async () => {
            if (mode === 'rejects') throw new Error(secret);
            if (mode === 'throws') throw new TypeError(secret);
            return new Response(secret, { status: 200 });
          }) as unknown as typeof fetch;
          const out: string[] = [];
          const err: string[] = [];
          const result = await runBlock(key, spec(key), { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fetchStep });

          expect(result.pass).toBe(false);
          expect(fixed.has(result.failureKind ?? '')).toBe(true);
          expect([...out, ...err].some((l) => l.includes(secret))).toBe(false);
          expect(out.some((l) => l.startsWith('confirmed:'))).toBe(false);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('runs the demo without throwing when the step is replaced by a throwing function', async () => {
    await fc.assert(
      fc.asyncProperty(TAG, async (tag) => {
        const out: string[] = [];
        const fetchStep = (async () => {
          throw new Error(tag);
        }) as unknown as typeof fetch;
        const pass = await runDemo({ out: (l) => out.push(l), err: () => {} }, { fetch: fetchStep });

        expect(pass).toBe(false);
        expect(out.at(-1)).toBe('demo: fail');
        expect(out.some((l) => l.includes(tag) && !/^demo \d+\tfail\t[a-z-]+$/.test(l) && !l.startsWith('demo'))).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
