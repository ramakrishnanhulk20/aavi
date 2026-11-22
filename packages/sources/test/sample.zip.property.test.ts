// Does not cover the count range, the summary text, or Detroit's sample output (sample.test.ts).
// Addresses are built at run time, so no home address is written in this file.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { runSample, sampleInput } from '../src/sample.js';
import { specFor } from '../src/specs.js';
import { trimEdges } from '../src/address.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { allowedText, houseNumber, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { twoStepReply } from './helpers/rowIds.js';

const nys = specFor('nys') as SourceSpec;
const detroit = specFor('detroit') as SourceSpec;

const addressText = fc
  .tuple(houseNumber, word, fc.constantFrom('St', 'Ave', 'Rd', 'Blvd'))
  .map(([n, s, t]) => `${n} ${s} ${t}`);

const padding = fc.string({ unit: fc.constantFrom(' ', '\t', '\r', '\n'), maxLength: 4 });

const usableZip = fc.tuple(padding, fc.stringMatching(/^[0-9]{5}$/), padding);

// A row ZIP as a live reply may carry it: text, padded text, empty text, a number, null, or a missing key.
const rowZip = fc.oneof(
  usableZip.map(([a, z, b]) => ({ present: true as const, value: a + z + b })),
  allowedText({ minLength: 1, maxLength: 10 }).map((value) => ({ present: true as const, value })),
  padding.map((value) => ({ present: true as const, value })),
  fc.integer().map((value) => ({ present: true as const, value })),
  fc.constantFrom<unknown>(null, true, false, [], {}).map((value) => ({ present: true as const, value })),
  fc.constant({ present: false as const }),
);

describe('sample typed text', () => {
  // Feature: socrata-nys, Property 14: The sample types the row's own ZIP
  // **Validates: Requirements 5.4, 5.5, 5.6**
  it('Property 14: sampleInput types the row ZIP, or gives null for a ZIP that is not usable text', () => {
    fc.assert(
      fc.property(
        addressText,
        fc.oneof(
          fc.constant<string | null>(null),
          usableZip.map(([a, z, b]) => a + z + b),
          padding,
          allowedText({ maxLength: 10 }),
        ),
        (address, zip) => {
          const result = sampleInput(nys, { address, zip });
          const trimmed = zip === null ? '' : trimEdges(zip);
          if (trimmed === '') {
            expect(result).toBeNull();
          } else {
            expect(result).toBe(`${address}, ${nys.locality.state} ${trimmed}`);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 14: The sample types the row's own ZIP
  // **Validates: Requirements 5.4, 5.5, 5.6**
  it('Property 14: a spec without zipField keeps the city and state text', () => {
    fc.assert(
      fc.property(addressText, fc.option(allowedText({ maxLength: 10 }), { nil: null }), (address, zip) => {
        expect(sampleInput(detroit, { address, zip })).toBe(
          `${address}, ${detroit.locality.city}, ${detroit.locality.state}`,
        );
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 14: The sample types the row's own ZIP
  // **Validates: Requirements 5.4, 5.5, 5.6**
  it('Property 14: a row with no usable ZIP is counted unresolved and never reaches lookup', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(addressText, rowZip), { minLength: 1, maxLength: 5 }),
        async (rows) => {
          const typed: string[] = [];
          const fake = createFakeFetch((url) => {
            if (url.host === 'geocoding.geo.census.gov') {
              typed.push(url.searchParams.get('address') ?? '');
              return { json: { result: { addressMatches: [] } } };
            }
            const select = url.searchParams.get('$select') ?? '';
            if (select.startsWith('count(')) return { json: [{ n: String(rows.length) }] };
            const feedRows = rows.map(([address, zip]) => {
              const out: Record<string, unknown> = { street_address: address };
              if (zip.present) out.zip_code = zip.value;
              return out;
            });
            return twoStepReply(url, feedRows);
          });

          const summary = await runSample(nys, rows.length, {
            fetch: fake.fetch,
            randomInt: (max) => max - 1,
          });

          const expectedTyped = rows.flatMap(([address, zip]) => {
            if (!zip.present || typeof zip.value !== 'string') return [];
            const trimmed = trimEdges(zip.value);
            return trimmed === '' ? [] : [`${address}, NY ${trimmed}`];
          });

          expect(typed.slice().sort()).toEqual(expectedTyped.slice().sort());
          expect(summary.unresolved).toBe(rows.length - expectedTyped.length);
          expect(summary.selected).toBe(expectedTyped.length);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
