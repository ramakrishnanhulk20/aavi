// This file does not cover failure paths (see lookup.failures.property.test.ts) or recorded fixtures.
// Every address here is built by fast-check at run time.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { lookup } from '../src/lookup.js';
import { detroitSpec } from '../src/specs.js';
import { classifyRecord, overallClass } from '../src/classify.js';
import { buildAnswer } from '../src/answer.js';
import { asOfFromValue } from '../src/asof.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, rawValue, sourceSpec, feedRow } from './helpers/generators.js';
import { homeIsReadable, rowLineAt, lettersFor } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const MARKER = 'nonkept-marker';

const wholeField = spec.wholeLine!.field;
const utilityField = spec.utilitySide!.raiseOnly![0]!.field;
const homeField = spec.homeSide!.raiseOnly![0]!.field;

// Raw values drawn from the live vocabulary and from arbitrary junk, never holding a marker.
const raw = fc.oneof(
  fc.constantFrom(...Object.keys(spec.wholeLine!.classMap)),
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
        houseNumber,
        fc.array(fc.record({ kept: fc.boolean(), triple: rawTriple }), { minLength: 1, maxLength: 5 }),
        fc.nat(1_000_000),
        async (visitor, number, plan, salt) => {
          fc.pre(plan.some((p) => p.kept));
          fc.pre(homeIsReadable(visitor.matchedAddress));
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;

          const rows = plan.map((p, i) => ({
            address: `${rowLineAt(visitor.matchedAddress, i)}${lettersFor(salt)}`,
            kept: p.kept,
            marker: `${MARKER}-${i}-${salt}`,
            triple: p.triple,
          }));
          const attrs = rows.map((r, i) => ({
            attributes: {
              OBJECTID: i + 1,
              [spec.addressField]: r.address,
              [wholeField]: r.kept ? r.triple.whole : r.marker,
              [utilityField]: r.kept ? r.triple.utility : r.marker,
              [homeField]: r.kept ? r.triple.home : r.marker,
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
              'asOf', 'base', 'class', 'homeSide', 'matchedAddress', 'recordCount',
              'sourceName', 'sourceUrl', 'state', 'utilitySide', 'wholeLine',
            ].sort(),
          );
          expect(result.matchedAddress).toBe(visitor.matchedAddress);
          expect(result.recordCount).toBe(rows.filter((r) => r.kept).length);
          expect(result.sourceName).toBe(spec.name);
          expect(result.sourceUrl).toBe(spec.publisherPage);
          expect(result.asOf).toBe('date not published');
          expect(result.class).toBeDefined();

          const keptRows = rows.filter((r) => r.kept);
          const fromOneRow = keptRows.some((r) => {
            const expected = classifyRecord({ [wholeField]: r.triple.whole, [utilityField]: r.triple.utility, [homeField]: r.triple.home }, spec);
            return (
              expected.overall === result.class &&
              expected.base === result.base &&
              JSON.stringify(result.wholeLine) === JSON.stringify(expected.wholeLine) &&
              JSON.stringify(result.utilitySide) === JSON.stringify(expected.utilitySide) &&
              JSON.stringify(result.homeSide) === JSON.stringify(expected.homeSide)
            );
          });
          expect(fromOneRow).toBe(true);

          const text = JSON.stringify(result);
          expect(text).not.toContain(MARKER);
          for (const r of rows.filter((x) => !x.kept)) expect(text).not.toContain(r.address);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: classifier, Property 10: The Answer carries the parts of one chosen row
  // **Validates: Requirements 6.1, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 11.7**
  it('Property 10: the Answer carries the parts of the first row with the most severe overall', () => {
    const cases = sourceSpec.chain((s) =>
      fc.record({
        spec: fc.constant(s),
        rows: fc.array(feedRow(s), { minLength: 1, maxLength: 20 }),
        matched: word.map((w) => `${w} MATCHED`),
      }),
    );
    fc.assert(
      fc.property(cases, ({ spec: s, rows, matched }) => {
        const answer = buildAnswer(s, matched, rows);
        const results = rows.map((r) => classifyRecord(r, s));
        const overall = overallClass(results.map((r) => r.overall));
        const index = results.findIndex((r) => r.overall === overall);
        const chosen = results[index]!;
        const row = rows[index]!;

        expect(Object.keys(answer).sort()).toEqual(
          [
            'state', 'matchedAddress', 'class', 'base', 'wholeLine', 'utilitySide', 'homeSide',
            'recordCount', 'sourceName', 'sourceUrl', 'asOf',
          ].sort(),
        );
        expect(answer.state).toBe('answer');
        expect(answer.matchedAddress).toBe(matched);
        expect(answer.class).toBe(overall);
        expect(answer.recordCount).toBe(rows.length);
        expect(answer.sourceName).toBe(s.name);
        expect(answer.sourceUrl).toBe(s.publisherPage);
        expect(answer.base).toBe(chosen.base);
        // layer-edit gives the placeholder that lookup replaces. row-field reads the chosen row only.
        if (s.asOf.kind === 'none') expect(answer.asOf).toBe('date not published');
        else if (s.asOf.kind === 'layer-edit') expect(answer.asOf).toBe('date unavailable');
        else expect(answer.asOf).toEqual(asOfFromValue(row[s.asOf.field], 'record date'));
        expect(answer.wholeLine).toEqual(chosen.wholeLine);
        expect(answer.utilitySide).toEqual(chosen.utilitySide);
        expect(answer.homeSide).toEqual(chosen.homeSide);

        // Raw values are the chosen row's own values, with null kept as null.
        const rawsOf = (side: typeof answer.utilitySide): unknown[] =>
          side === 'not-published' ? [] : side.parts.map((p) => p.raw);
        const fieldsOf = (side: typeof s.utilitySide): string[] =>
          side === undefined ? [] : [...(side.official ? [side.official.field] : []), ...(side.raiseOnly ?? []).map((p) => p.field)];
        if (answer.wholeLine !== 'not-published') {
          expect(Object.is(answer.wholeLine.raw, row[s.wholeLine!.field])).toBe(true);
        } else {
          expect(s.wholeLine).toBeUndefined();
        }
        for (const [side, declared] of [[answer.utilitySide, s.utilitySide], [answer.homeSide, s.homeSide]] as const) {
          const fields = fieldsOf(declared);
          expect(side === 'not-published').toBe(fields.length === 0);
          const got = rawsOf(side);
          expect(got).toHaveLength(fields.length);
          fields.forEach((f, i) => expect(Object.is(got[i], row[f])).toBe(true));
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
