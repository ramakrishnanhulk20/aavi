// Does not cover the layer-edit read in lookup, the address match, or any fetch path.
// Covers only how buildAnswer chooses one row from the kept rows.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildAnswer } from '../src/answer.js';
import { asOfFromValue } from '../src/asof.js';
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import { feedRow, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ADDRESS = '2 WOODWARD AVE, DETROIT, MI, 48226';

const specAndRows = sourceSpec.chain((spec) =>
  fc.array(feedRow(spec), { minLength: 1, maxLength: 6 }).map((rows) => ({ spec, rows })),
);

const unclassifiable = fc.constantFrom<unknown>(null, undefined, 'text', 42, ['a']);

describe('the answer is one chosen row', () => {
  // Feature: source-shapes, Property 14: The answer is one chosen row
  // **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 7.8**
  it('Property 14: class, count and every shown part come from the first worst row', () => {
    fc.assert(
      fc.property(specAndRows, ({ spec, rows }) => {
        const results = rows.map((r) => classifyRecord(r, spec));
        const worst = SEVERITY_ORDER.find((c) => results.some((r) => r.overall === c));
        const index = results.findIndex((r) => r.overall === worst);
        const chosen = results[index]!;

        const answer = buildAnswer(spec, ADDRESS, rows);

        expect(answer.class).toBe(worst);
        expect(answer.recordCount).toBe(rows.length);
        expect(answer.base).toEqual(chosen.base);
        expect(answer.wholeLine).toEqual(chosen.wholeLine);
        expect(answer.utilitySide).toEqual(chosen.utilitySide);
        expect(answer.homeSide).toEqual(chosen.homeSide);
        expect(answer.matchedAddress).toBe(ADDRESS);
        expect(answer.sourceName).toBe(spec.name);
        expect(answer.sourceUrl).toBe(spec.publisherPage);

        if (spec.asOf.kind === 'row-field') {
          expect(answer.asOf).toEqual(asOfFromValue(rows[index]![spec.asOf.field], 'record date'));
        } else if (spec.asOf.kind === 'none') {
          expect(answer.asOf).toBe('date not published');
        } else {
          expect(answer.asOf).toBe('date unavailable');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: source-shapes, Property 14: The answer is one chosen row
  // **Validates: Requirements 6.1, 6.5, 7.8**
  it('Property 14: a row that cannot be classified makes the builder throw', () => {
    fc.assert(
      fc.property(
        specAndRows,
        unclassifiable,
        fc.nat(),
        ({ spec, rows }, bad, at) => {
          const kept: unknown[] = [...rows];
          kept.splice(at % (rows.length + 1), 0, bad);
          expect(() => buildAnswer(spec, ADDRESS, kept as never)).toThrow();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
