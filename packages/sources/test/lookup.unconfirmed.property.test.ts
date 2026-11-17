// Does not cover Feed error handling or the transport limits.
// Every address here is generated at run time. No street address is stored in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { SEVERITY_ORDER } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, type GeneratedMatch } from './helpers/generators.js';
import { RUNS } from './helpers/propertyConfig.js';

type Kind = 'kept' | 'other' | 'null' | 'empty' | 'zero' | 'two';

interface RowPlan {
  kind: Kind;
  cls: Class;
}

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
const UNCONFIRMED: readonly Kind[] = ['null', 'empty', 'zero', 'two'];

const rawFor = (cls: Class): string => {
  const key = Object.keys(spec.classMap).find((k) => spec.classMap[k] === cls);
  if (key === undefined) throw new Error('class has no raw value in the spec');
  return key;
};

const rank = (cls: Class): number => SEVERITY_ORDER.indexOf(cls);

const rowPlan: fc.Arbitrary<RowPlan> = fc.record({
  kind: fc.constantFrom<Kind>('kept', 'kept', 'other', 'null', 'empty', 'zero', 'two'),
  cls: fc.constantFrom<Class>(...SEVERITY_ORDER),
});

async function run(visitor: GeneratedMatch, typed: string, rows: RowPlan[]) {
  let keptOrdinal = 0;
  const addresses = rows.map((row, i) =>
    row.kind === 'null' ? null : row.kind === 'empty' ? '' : `${i + 1} ROWSTREET${i}`,
  );
  const markers = rows.map((row, i) => {
    if (row.kind === 'kept') return `KEPT-${keptOrdinal++}`;
    return row.kind === 'other' ? 'OTHER' : `UNCONFIRMED-MARKER-${i}`;
  });
  const kindByInput = new Map<string, Kind>();
  addresses.forEach((address, i) => {
    if (address) {
      kindByInput.set(
        `${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`,
        rows[i]!.kind,
      );
    }
  });

  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
      const kind = kindByInput.get(asked);
      if (kind === undefined) return undefined;
      const other: GeneratedMatch = { ...visitor, matchedAddress: `${visitor.matchedAddress}X` };
      const matches =
        kind === 'kept' ? [visitor] : kind === 'other' ? [other] : kind === 'two' ? [visitor, visitor] : [];
      return { json: { result: { addressMatches: matches } } };
    }
    if (url.host === FEED_HOST) {
      const features = rows.map((row, i) => ({
        attributes: {
          [spec.addressField]: addresses[i],
          [spec.wholeLineField]: rawFor(row.cls),
          [spec.utilitySideField]: markers[i],
          [spec.homeSideField]: markers[i],
        },
      }));
      return { json: { features } };
    }
    return undefined;
  });

  const result = await lookup(spec, typed, { fetch: fake.fetch });
  return { result, markers };
}

describe('lookup with unconfirmed candidates', () => {
  it('Property 22: a more severe unconfirmed candidate gives could-not-confirm-unique-match', async () => {
    // Feature: core-slice, Property 22: A more severe unconfirmed candidate prevents an answer
    // **Validates: Requirements 8.9, 8.10, 15.11**
    await fc.assert(
      fc.asyncProperty(
        geocoderMatch,
        fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`),
        fc.array(rowPlan, { minLength: 1, maxLength: 5 }),
        async (visitor, typed, rows) => {
          const kept = rows.filter((r) => r.kind === 'kept');
          const unconfirmed = rows.filter((r) => UNCONFIRMED.includes(r.kind));
          const { result, markers } = await run(visitor, typed, rows);

          if (kept.length === 0) {
            expect(result).toEqual({ state: 'no-exact-match' });
            return;
          }

          const worstKept = Math.min(...kept.map((r) => rank(r.cls)));
          const worstUnconfirmed = Math.min(...unconfirmed.map((r) => rank(r.cls)));
          if (unconfirmed.length > 0 && worstUnconfirmed < worstKept) {
            expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
            expect(Object.keys(result)).toEqual(['state']);
            return;
          }

          expect(result.state).toBe('answer');
          if (result.state !== 'answer') return;
          expect(result.recordCount).toBe(kept.length);
          expect(result.class).toBe(SEVERITY_ORDER[worstKept]);

          const without = await run(
            visitor,
            typed,
            rows.filter((r) => !UNCONFIRMED.includes(r.kind)),
          );
          expect(result).toEqual(without.result);

          const text = JSON.stringify(result);
          rows.forEach((row, i) => {
            if (UNCONFIRMED.includes(row.kind)) expect(text).not.toContain(markers[i]!);
          });
        },
      ),
      { numRuns: RUNS },
    );
  });
});
