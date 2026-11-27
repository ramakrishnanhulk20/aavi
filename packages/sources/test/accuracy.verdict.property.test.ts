// Does not cover how the counts are gathered, the other report lines, the totals row or the exit code.
// Counts come from the generator, never from a run against a city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatCityReport, verdictFor, withVerdict, type CityCounts } from '../scripts/accuracy.js';
import { cityCounts } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function oneRecordMoreSevere(counts: CityCounts): number {
  return counts.classMoreSevere - counts.classMoreSevereMultiRecord;
}

describe('Property 13: the verdict', () => {
  /**
   * **Validates: Requirements 9.6, 9.7, 9.8, 9.9, 9.10, 9.11**
   */
  it('passes exactly when wrong-record, less-severe, near-miss-matched and one-record more-severe are all zero', () => {
    fc.assert(
      fc.property(cityCounts, (counts) => {
        const clean =
          counts.wrongRecord === 0 &&
          counts.classLessSevere === 0 &&
          counts.nearMissMatched === 0 &&
          oneRecordMoreSevere(counts) <= 0;
        const result = verdictFor(counts);
        expect(result.verdict === 'pass').toBe(clean);
        expect(result.failReason === undefined).toBe(clean);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('names the first failing rule in the order wrong-record, less-severe, near-miss-matched, more-severe-one-record', () => {
    fc.assert(
      fc.property(cityCounts, (counts) => {
        const { failReason } = verdictFor(counts);
        if (counts.wrongRecord > 0) expect(failReason).toBe('wrong-record');
        else if (counts.classLessSevere > 0) expect(failReason).toBe('less-severe');
        else if (counts.nearMissMatched > 0) expect(failReason).toBe('near-miss-matched');
        else if (oneRecordMoreSevere(counts) > 0) expect(failReason).toBe('more-severe-one-record');
        else expect(failReason).toBeUndefined();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never fails a city for a refusal, a pick failure or an unresolved row', () => {
    fc.assert(
      fc.property(
        cityCounts,
        fc.nat({ max: 1000 }),
        fc.nat({ max: 1000 }),
        fc.nat({ max: 1000 }),
        (counts, refused, couldNotPick, unresolved) => {
          const changed: CityCounts = {
            ...counts,
            unresolved,
            visitorCouldNotPick: couldNotPick,
            nonAnswerCounts: Object.fromEntries(
              Object.keys(counts.nonAnswerCounts).map((state) => [state, refused]),
            ) as CityCounts['nonAnswerCounts'],
          };
          expect(verdictFor(changed)).toEqual(verdictFor(counts));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('is not moved by the confirm-address, started-as or shown-for-confirmation counts', () => {
    fc.assert(
      fc.property(
        cityCounts,
        fc.nat({ max: 1000 }),
        fc.nat({ max: 1000 }),
        fc.nat({ max: 1000 }),
        fc.nat({ max: 1000 }),
        (counts, confirmed, startedConfirm, startedChoices, shown) => {
          const changed: CityCounts = {
            ...counts,
            startedAsConfirmAddress: startedConfirm,
            startedAsMoreThanOneAddress: startedChoices,
            nearMissShownForConfirmation: shown,
            nonAnswerCounts: { ...counts.nonAnswerCounts, 'confirm-address': confirmed },
          };
          expect(verdictFor(changed)).toEqual(verdictFor(counts));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
  it('gives an empty city a pass, and a city with no answers the verdict of its other counts', () => {
    fc.assert(
      fc.property(cityCounts, (counts) => {
        const noAnswers: CityCounts = {
          ...counts,
          answered: 0,
          sameRecord: 0,
          wrongRecord: 0,
          classSame: 0,
          classMoreSevere: 0,
          classMoreSevereMultiRecord: 0,
          classLessSevere: 0,
        };
        const expected = noAnswers.nearMissMatched > 0 ? 'fail' : 'pass';
        expect(verdictFor(noAnswers).verdict).toBe(expected);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('withVerdict stores the verdict and drops a stale reason, and the report ends with it', () => {
    fc.assert(
      fc.property(cityCounts, (counts) => {
        const stale: CityCounts = { ...counts, verdict: 'fail', failReason: 'wrong-record' };
        const settled = withVerdict(stale);
        const expected = verdictFor(counts);
        expect(settled.verdict).toBe(expected.verdict);
        expect(settled.failReason).toBe(expected.failReason);
        if (expected.failReason === undefined) expect('failReason' in settled).toBe(false);

        const last = formatCityReport(settled).at(-1);
        const text = expected.failReason === undefined ? 'pass' : `fail ${expected.failReason}`;
        expect(last).toBe(`${counts.key} accuracy: ${text}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a more severe answer from many records alone does not fail the city', () => {
    fc.assert(
      fc.property(cityCounts, fc.integer({ min: 1, max: 50 }), (counts, many) => {
        const base: CityCounts = {
          ...counts,
          wrongRecord: 0,
          classLessSevere: 0,
          nearMissMatched: 0,
          classMoreSevere: many,
          classMoreSevereMultiRecord: many,
        };
        expect(verdictFor(base)).toEqual({ verdict: 'pass' });
        expect(verdictFor({ ...base, classMoreSevere: many + 1 })).toEqual({
          verdict: 'fail',
          failReason: 'more-severe-one-record',
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
