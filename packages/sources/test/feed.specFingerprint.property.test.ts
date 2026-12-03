// Covers specFingerprint refusing a live field list that lacks a name the spec covers. Does not cover the
// hash value itself, coded-value labels, the live read, the cache, or how callers react to the refusal.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldCoverage, specFingerprint, type FieldInfo } from '../src/feed.js';
import type { SourceSpec } from '../src/types.js';
import { wideSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// The name a covered field has in the live list. Only a CKAN spec with an address table prefixes names.
function liveName(_spec: SourceSpec, name: string): string {
  return name;
}

const extraNames = fc.uniqueArray(
  fc.string({ unit: fc.constantFrom('x', 'y', 'z', '9'), minLength: 3, maxLength: 8 }).map((s) => `extra_${s}`),
  { maxLength: 5 },
);

// A live list holding every covered name, plus unrelated columns, with exactly one covered name left out.
const missingOne = (specs: fc.Arbitrary<SourceSpec>) =>
  specs.chain((spec) => {
    const covered = fieldCoverage(spec).map((n) => liveName(spec, n));
    return fc.tuple(fc.constant(spec), fc.constantFrom(...covered), extraNames, fc.infiniteStream(fc.nat()));
  }).map(([spec, dropped, extras, rolls]) => {
    const names = [...new Set([...fieldCoverage(spec).map((n) => liveName(spec, n)), ...extras])].filter((n) => n !== dropped);
    const live: FieldInfo[] = names.map((name) => ({ name, type: 'esriFieldTypeString' }));
    const next = rolls[Symbol.iterator]();
    for (let i = live.length - 1; i > 0; i--) {
      const j = (next.next().value as number) % (i + 1);
      [live[i], live[j]] = [live[j] as FieldInfo, live[i] as FieldInfo];
    }
    return { spec, dropped, live };
  });

function refuses(spec: SourceSpec, live: readonly FieldInfo[], dropped: string): void {
  expect(live.some((f) => f.name === dropped)).toBe(false);
  expect(specFingerprint(spec, live)).toBe('fields-missing');
}

// Feature: m8-fixes-2, Property 1: specFingerprint refuses a live list missing a covered name
describe('Property 1: specFingerprint refuses a live list missing a covered name', () => {
  // **Validates: Requirements 1.6, 1.12**
  it('returns fields-missing for any spec shape when one covered name is absent', () => {
    fc.assert(
      fc.property(missingOne(wideSourceSpec), ({ spec, dropped, live }) => {
        refuses(spec, live, dropped);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('holds for an ArcGIS spec', () => {
    fc.assert(
      fc.property(missingOne(wideSourceSpec.filter((s) => s.dialect === 'arcgis')), ({ spec, dropped, live }) => {
        refuses(spec, live, dropped);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('holds for a Socrata spec', () => {
    fc.assert(
      fc.property(missingOne(wideSourceSpec.filter((s) => s.dialect === 'socrata')), ({ spec, dropped, live }) => {
        refuses(spec, live, dropped);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('holds for a CKAN spec without an address table', () => {
    fc.assert(
      fc.property(
        missingOne(wideSourceSpec.filter((s) => s.dialect === 'ckan' && s.addressTable === undefined)),
        ({ spec, dropped, live }) => {
          refuses(spec, live, dropped);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('holds for a CKAN spec with an address table', () => {
    fc.assert(
      fc.property(
        missingOne(wideSourceSpec.filter((s) => s.dialect === 'ckan' && s.addressTable !== undefined)),
        ({ spec, dropped, live }) => {
          refuses(spec, live, dropped);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
