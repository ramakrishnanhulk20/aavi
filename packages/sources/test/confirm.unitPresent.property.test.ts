// Does not cover the town and ZIP checks, the fraction, or the lookup end to end. It covers
// only how a non-blank unit value changes the verdict of one row.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HomeKey } from '../src/address.js';
import { confirmCandidates, rowPasses, toConfirmResult } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { trimmedWhitespace } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Testville', state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
  addressField: 'ADDR',
  houseNumberField: 'HOUSE',
  unitField: 'UNIT',
  addressPattern: 'split',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
  fieldsHash: '0'.repeat(64),
} as SourceSpec;

const TARGET = '414 GRANT ST, TESTVILLE, PA, 15000';
const HOME: HomeKey = { houseNumber: '414', suffix: null, streetPart: 'GRANT', zip: '15000', town: 'TESTVILLE' };

const EDGE = /^[ \t\r\n]+|[ \t\r\n]+$/g;

// Answers every query with the target, so only the unit rule can stop a row from being kept.
function geocoder(): { deps: Deps; calls: () => number } {
  let calls = 0;
  const stub = (async (): Promise<Response> => {
    calls++;
    const body = { result: { addressMatches: [{ matchedAddress: TARGET, addressComponents: {} }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { deps: { fetch: stub }, calls: () => calls };
}

const row = (unit: unknown): FeedRow =>
  ({ HOUSE: '414', ADDR: 'GRANT ST', TOWN: 'Testville', ZIPCODE: '15000', UNIT: unit }) as FeedRow;

const nonBlankUnit = fc
  .tuple(trimmedWhitespace, fc.string({ minLength: 1, maxLength: 8 }), trimmedWhitespace)
  .filter(([, core]) => core.replace(EDGE, '') !== '')
  .map(([a, core, b]) => a + core + b);

const blankUnit = fc.oneof(fc.constant(undefined), fc.constant(null), trimmedWhitespace);

describe('a row with a unit', () => {
  // Feature: m8-fixes, Property 12: A non-blank unit value takes a row out of contention
  // **Validates: Requirements 3.4**
  it('is unconfirmed, never kept, and costs no Geocoder call', async () => {
    await fc.assert(
      fc.asyncProperty(nonBlankUnit, async (unit) => {
        const g = geocoder();
        const verdict = await rowPasses(spec, row(unit), HOME, TARGET, g.deps);
        expect(verdict).toBe('unconfirmed-unit-present');
        expect(toConfirmResult(verdict)).toBe('unconfirmed');
        expect(g.calls()).toBe(0);

        const rows = [row(unit)];
        const confirmed = await confirmCandidates(spec, HOME, TARGET, rows, geocoder().deps);
        expect(confirmed).not.toBe('failed');
        if (confirmed !== 'failed') {
          expect(confirmed.kept).toEqual([]);
          expect(confirmed.unconfirmed).toEqual(rows);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes, Property 12: A non-blank unit value takes a row out of contention
  // **Validates: Requirements 3.4**
  it('does not change a row whose unit is blank, empty or absent', async () => {
    await fc.assert(
      fc.asyncProperty(blankUnit, async (unit) => {
        const bare = row(unit);
        if (unit === undefined) delete (bare as Record<string, unknown>).UNIT;
        expect(await rowPasses(spec, bare, HOME, TARGET, geocoder().deps)).toBe('keep');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
