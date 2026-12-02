// Does not cover: the Census call, the time budget, the link check on the utility list, or how a real candidate becomes a result.
// Feature: public-routes, Property 2: The combiner never answers while a candidate is unresolved
// Validates: Requirements 6.3, 6.4, 6.5, 6.8, 6.9, 29.2
// Feature: m8-fixes, Property 8: combine resolves source-changed only when it is the sole non-definite kind
// Validates: Requirements 1.11, 1.12, 1.15
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { combine } from '../src/route.js';
import type { Answer, LookupResult, SourceSpec } from '../src/types.js';
import { classValue } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Kind = 'answer' | 'unavailable' | 'unconfirmed' | 'no-exact-match' | 'other-state' | 'missing' | 'source-changed';

// 'other-state' is any state the combiner has no rule for. It must count as unavailable.
const kind: fc.Arbitrary<Kind> = fc.constantFrom(
  'answer',
  'unavailable',
  'unconfirmed',
  'no-exact-match',
  'other-state',
  'missing',
  'source-changed',
);

const otherState = fc.constantFrom('address-not-found', 'not-covered', 'more-than-one-address', 'could-not-confirm-utility');

function resultFor(k: Kind, cls: Answer['class'], other: string, i: number): LookupResult {
  switch (k) {
    case 'answer':
      return { state: 'answer', matchedAddress: `${i} TEST ST`, class: cls, base: cls } as unknown as Answer;
    case 'unavailable':
      return { state: 'source-unavailable' };
    case 'unconfirmed':
      return { state: 'could-not-confirm-unique-match' };
    case 'no-exact-match':
      return { state: 'no-exact-match' };
    case 'other-state':
      return { state: other } as unknown as LookupResult;
    case 'missing':
      return undefined as unknown as LookupResult;
    case 'source-changed':
      return { state: 'source-changed' } as unknown as LookupResult;
  }
}

// The spec does not rank source-changed against could-not-confirm-unique-match, so that one pairing is left out here.
const outcomes = fc
  .array(fc.tuple(kind, classValue, otherState), { minLength: 1, maxLength: 8 })
  .filter((items) => !(items.some(([k]) => k === 'source-changed') && items.some(([k]) => k === 'unconfirmed')))
  .map((items) => {
  const kinds = items.map(([k]) => k);
  const specs = items.map((_, i) => ({ key: `spec${i}`, name: `Utility ${i}`, publisherPage: `https://u${i}.example/` }) as unknown as SourceSpec);
  const results = items.map(([k, c, o], i) => resultFor(k, c, o, i));
  return { kinds, specs, results };
});

const hasClassKey = (r: LookupResult): boolean => 'class' in r || 'base' in r;

describe('Property 2: the combiner never answers while a candidate is unresolved', () => {
  it('follows rules 6.3 to 6.7 in order and never answers early', () => {
    fc.assert(
      fc.property(outcomes, ({ kinds, specs, results }) => {
        const out = combine(results, specs);
        const answers = kinds.filter((k) => k === 'answer').length;
        const unresolved = kinds.some((k) => k === 'unavailable' || k === 'other-state' || k === 'missing');

        if (unresolved) {
          expect(out.state).toBe('source-unavailable');
        } else if (kinds.includes('source-changed')) {
          // Sole non-definite kind: answers and no-exact-match beside it never let a class through.
          expect(out.state).toBe('source-changed');
        } else if (kinds.includes('unconfirmed')) {
          expect(out.state).toBe('could-not-confirm-unique-match');
        } else if (answers >= 2) {
          expect(out.state).toBe('could-not-confirm-utility');
          if (out.state === 'could-not-confirm-utility') {
            const named = kinds.flatMap((k, i) => (k === 'answer' ? [specs[i]!.name] : []));
            expect(out.utilities.map((u) => u.name)).toEqual(named);
          }
        } else if (answers === 1) {
          const i = kinds.indexOf('answer');
          expect(out.state).toBe('answer');
          if (out.state === 'answer') {
            expect(out.source).toBe(specs[i]!.key);
            expect(out.matchedAddress).toBe((results[i] as Answer).matchedAddress);
            expect(out.class).toBe((results[i] as Answer).class);
          }
        } else {
          expect(out.state).toBe('no-exact-match');
        }

        if (out.state !== 'answer') expect(hasClassKey(out)).toBe(false);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never answers while any candidate is unavailable, or when two answer', () => {
    fc.assert(
      fc.property(outcomes, ({ kinds, specs, results }) => {
        const out = combine(results, specs);
        const answers = kinds.filter((k) => k === 'answer').length;
        const unresolved = kinds.some((k) => k === 'unavailable' || k === 'other-state' || k === 'missing');
        if (unresolved || answers >= 2) expect(out.state).not.toBe('answer');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never returns a class when any result is non-definite', () => {
    fc.assert(
      fc.property(outcomes, ({ kinds, specs, results }) => {
        const out = combine(results, specs);
        const nonDefinite = kinds.some((k) => k !== 'answer' && k !== 'no-exact-match');
        if (nonDefinite) {
          expect(out.state).not.toBe('answer');
          expect(hasClassKey(out)).toBe(false);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives source-changed when it is the only non-definite kind, even beside an answer', () => {
    const specs = [0, 1].map((i) => ({ key: `spec${i}`, name: `Utility ${i}`, publisherPage: `https://u${i}.example/` }) as unknown as SourceSpec);
    const changed = { state: 'source-changed' } as unknown as LookupResult;
    const answer = resultFor('answer', 'non-lead', '', 1);
    expect(combine([changed, answer], specs)).toEqual({ state: 'source-changed' });
    expect(combine([changed, resultFor('no-exact-match', 'lead', '', 1)], specs)).toEqual({ state: 'source-changed' });
    expect(combine([changed, { state: 'source-unavailable' }], specs)).toEqual({ state: 'source-unavailable' });
  });

  it('gives source-unavailable when results and specs differ in length', () => {
    fc.assert(
      fc.property(outcomes, ({ specs, results }) => {
        expect(combine(results.slice(1), specs).state).toBe('source-unavailable');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives not-covered for an empty set', () => {
    expect(combine([], [])).toEqual({ state: 'not-covered' });
  });
});
