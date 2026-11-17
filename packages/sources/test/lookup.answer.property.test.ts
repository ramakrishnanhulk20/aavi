// This file does not cover failure paths (see lookup.failures.property.test.ts) or recorded fixtures.
// Every address here is built by fast-check at run time.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { lookup } from '../src/lookup.js';
import { detroitSpec } from '../src/spec.js';
import { classify } from '../src/classify.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, rawValue } from './helpers/generators.js';
import { RUNS } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const MARKER = 'nonkept-marker';

// Raw values drawn from the live vocabulary and from arbitrary junk, never holding a marker.
const raw = fc.oneof(
  fc.constantFrom(...Object.keys(spec.classMap)),
  rawValue.filter((v) => typeof v !== 'string' || !v.includes(MARKER)),
);

const rawTriple = fc.record({ whole: raw, utility: raw, home: raw });

describe('lookup Answer', () => {
  // Feature: core-slice, Property 9: Answer shape and fidelity
  // **Validates: Requirements 7.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7**
  it('Property 9: the Answer carries the Geocoder address, spec source and the fixed date text', async () => {
    await fc.assert(
      fc.asyncProperty(
        geocoderMatch,
        word,
        houseNumber,
        fc.array(fc.record({ kept: fc.boolean(), triple: rawTriple }), { minLength: 1, maxLength: 5 }),
        fc.nat(1_000_000),
        async (visitor, typedWord, number, plan, salt) => {
          fc.pre(plan.some((p) => p.kept));
          const typed = `${number} ${typedWord} typed`;
          expect(typed).not.toBe(visitor.matchedAddress);

          const rows = plan.map((p, i) => ({
            address: `${number} ROW${i}X${salt}`,
            kept: p.kept,
            marker: `${MARKER}-${i}-${salt}`,
            triple: p.triple,
          }));
          const attrs = rows.map((r) => ({
            attributes: {
              [spec.addressField]: r.address,
              [spec.wholeLineField]: r.kept ? r.triple.whole : r.marker,
              [spec.utilitySideField]: r.kept ? r.triple.utility : r.marker,
              [spec.homeSideField]: r.kept ? r.triple.home : r.marker,
            },
          }));
          const other = {
            matchedAddress: `${visitor.matchedAddress} OTHER`,
            addressComponents: visitor.addressComponents,
          };

          const fake = createFakeFetch((url) => {
            if (url.href.startsWith(spec.endpoint)) return { json: { features: attrs } };
            const asked = url.searchParams.get('address') ?? '';
            if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
            const row = rows.find((r) => asked.startsWith(`${r.address}, `));
            if (!row) return undefined;
            return { json: { result: { addressMatches: [row.kept ? visitor : other] } } };
          });

          const result = await lookup(spec, typed, { fetch: fake.fetch });
          if (result.state !== 'answer') throw new Error(`expected an answer, got ${result.state}`);

          expect(Object.keys(result).sort()).toEqual(
            [
              'asOf', 'class', 'homeSideRaw', 'matchedAddress', 'recordCount',
              'sourceName', 'sourceUrl', 'state', 'utilitySideRaw', 'wholeLineRaw',
            ].sort(),
          );
          expect(result.matchedAddress).toBe(visitor.matchedAddress);
          expect(result.recordCount).toBe(rows.filter((r) => r.kept).length);
          expect(result.sourceName).toBe(spec.name);
          expect(result.sourceUrl).toBe(spec.publisherPage);
          expect(result.asOf).toBe('date not published');
          expect(result.class).toBeDefined();

          const keptRows = rows.filter((r) => r.kept);
          const fromOneRow = keptRows.some(
            (r) =>
              Object.is(result.wholeLineRaw, r.triple.whole) &&
              Object.is(result.utilitySideRaw, r.triple.utility) &&
              Object.is(result.homeSideRaw, r.triple.home) &&
              classify(r.triple.whole, spec) === result.class,
          );
          expect(fromOneRow).toBe(true);

          const text = JSON.stringify(result);
          expect(text).not.toContain(MARKER);
          for (const r of rows.filter((x) => !x.kept)) expect(text).not.toContain(r.address);
        },
      ),
      { numRuns: RUNS },
    );
  });
});
