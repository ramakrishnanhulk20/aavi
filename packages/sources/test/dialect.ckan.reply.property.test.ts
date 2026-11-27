// Covers how the CKAN readers treat replies, counts and the group cap across the three dialects.
// It does not cover request text, the CKAN server helper or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { main } from '../scripts/crosscheck.js';
import { census, CensusError } from '../src/census.js';
import { classifyRecord } from '../src/classify.js';
import { completeRow, readCandidates, readCount, readGroups, readRange, readWholeNumber } from '../src/dialects/ckan.js';
import { groupCap, queryGroupedCounts, queryPartGroups, readFeedReply, ROW_ID_PROPERTY } from '../src/feed.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { lookup } from '../src/lookup.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { ckanSourceSpec, wideSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const LIMIT = 6;

const pittsburgh = specFor('pittsburgh') as SourceSpec;
const detroit = specFor('detroit') as SourceSpec;
const nys = specFor('nys') as SourceSpec;

const keyText = fc.string({ unit: fc.constantFrom(...'abcxyz_'), minLength: 1, maxLength: 6 });
// Names that exist on every object, so an inherited property cannot pass for a record value.
const keyArb = fc.oneof(keyText, fc.constantFrom('constructor', 'toString', 'valueOf', 'hasOwnProperty'));
const plainObject = fc.dictionary(keyArb, fc.jsonValue({ maxDepth: 2 }), { maxKeys: 5 });

// A record with the whole-number _id the candidate reader requires.
const withId = fc.tuple(plainObject, fc.nat()).map(([o, id]) => ({ ...o, _id: id }));

const element = fc.oneof(
  { weight: 12, arbitrary: withId },
  { weight: 2, arbitrary: plainObject },
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 1, arbitrary: fc.string({ maxLength: 5 }) },
  { weight: 1, arbitrary: fc.integer() },
  { weight: 1, arbitrary: fc.array(fc.jsonValue({ maxDepth: 1 }), { maxLength: 3 }) },
  { weight: 1, arbitrary: fc.boolean() },
);

const successValue = fc.oneof(
  { weight: 6, arbitrary: fc.constant<unknown>(true) },
  { weight: 1, arbitrary: fc.constantFrom<unknown>(false, 'true', 1, 0, null, 'false', [], {}) },
);

const recordsValue = fc.oneof(
  { weight: 6, arbitrary: fc.array(element, { maxLength: 5 }) },
  { weight: 1, arbitrary: fc.constantFrom<unknown>(null, 'x', 3, {}, true, { 0: {} }) },
);

const resultValue = fc.oneof(
  { weight: 6, arbitrary: fc.record({ records: recordsValue }, { requiredKeys: ['records'] }) },
  { weight: 1, arbitrary: fc.constantFrom<unknown>(null, [], 'x', 5, {}, false) },
);

// undefined is dropped by the JSON round trip, which gives a body with a missing key.
const envelope = fc
  .record({ success: successValue, result: resultValue }, { requiredKeys: [] })
  .map((body) => JSON.parse(JSON.stringify(body)) as unknown);

const anyBody: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 8, arbitrary: envelope },
  { weight: 1, arbitrary: fc.jsonValue({ maxDepth: 3 }) },
);

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The rule from the design, written out separately from the reader.
function expectedRecords(body: unknown): Record<string, unknown>[] | null {
  if (!isPlain(body) || body.success !== true) return null;
  const result = body.result;
  if (!isPlain(result) || !Array.isArray(result.records)) return null;
  if (!result.records.every(isPlain)) return null;
  return result.records as Record<string, unknown>[];
}

function hasGoodId(record: Record<string, unknown>): boolean {
  const id = record._id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0 && !Object.is(id, -0);
}

const wrap = (records: unknown[]) => ({ success: true, result: { records } });

describe('CKAN reply readers', () => {
  // Feature: ckan-pittsburgh, Property 9: The reply envelope decides complete rows or a named failure
  /**
   * **Validates: Requirements 5.4, 6.1, 6.2, 6.3**
   */
  it('Property 9: returns rows only for a true success, an object result and an array of objects', () => {
    const fields = ['a', 'b'];
    fc.assert(
      fc.property(anyBody, (body) => {
        const records = expectedRecords(body);
        const candidates = readCandidates(body, fields, LIMIT);
        const groups = readGroups(body, fields);
        if (records === null) {
          expect(candidates).toEqual({ kind: 'failed', reason: 'bad-shape' });
          expect(groups).toEqual({ kind: 'failed', reason: 'bad-shape' });
          expect(readCount(body)).toEqual({ kind: 'failed', reason: 'bad-shape' });
          expect(readRange(body)).toEqual({ kind: 'failed', reason: 'bad-shape' });
          return;
        }
        if (!records.every(hasGoodId)) {
          expect(candidates).toEqual({ kind: 'failed', reason: 'bad-shape' });
        } else if (records.length >= LIMIT) {
          expect(candidates).toEqual({ kind: 'incomplete' });
        } else {
          expect(candidates).toEqual({
            kind: 'rows',
            rows: records.map((r) => ({ ...completeRow(r, fields), [ROW_ID_PROPERTY]: String(r._id) })),
          });
        }
        expect(groups.kind).toBe('rows');
        if (groups.kind === 'rows') expect(groups.rows).toHaveLength(records.length);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 10: One row reader, declared keys only
  /**
   * **Validates: Requirements 5.6, 5.7, 9.8**
   */
  it('Property 10: a completed row has exactly the declared keys, untouched or null', () => {
    fc.assert(
      fc.property(plainObject, fc.uniqueArray(keyArb, { maxLength: 6 }), (record, fields) => {
        const row = completeRow(record, fields);
        expect(Object.keys(row)).toEqual(fields);
        for (const field of fields) {
          const expected = Object.hasOwn(record, field) ? record[field] : null;
          expect(Object.is(row[field], expected)).toBe(true);
        }

        const candidates = readCandidates(wrap([{ ...record, _id: 41 }]), fields, LIMIT);
        expect(candidates.kind).toBe('rows');
        if (candidates.kind === 'rows') expect(candidates.rows[0]).toEqual({ ...row, [ROW_ID_PROPERTY]: '41' });

        const groups = readGroups(wrap([record]), fields);
        expect(groups.kind).toBe('rows');
        if (groups.kind === 'rows') {
          expect(Object.keys(groups.rows[0] as object)).toEqual([...fields, 'n']);
          for (const field of fields) expect(groups.rows[0]?.[field]).toEqual(row[field]);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 10: One row reader, declared keys only
  /**
   * **Validates: Requirements 5.6, 5.7, 9.8**
   */
  it('Property 10: a row with every class field omitted classifies as unknown', () => {
    const stray = fc.dictionary(fc.string({ minLength: 1, maxLength: 5 }).map((s) => `!${s}`), fc.jsonValue({ maxDepth: 1 }), {
      maxKeys: 4,
    });
    fc.assert(
      fc.property(ckanSourceSpec, stray, (spec, extra) => {
        const read = readFeedReply(wrap([{ ...extra, _id: 7 }]), spec);
        expect(read.kind).toBe('rows');
        if (read.kind !== 'rows') return;
        expect(classifyRecord(read.rows[0], spec).overall).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 11: A cut-short candidate list is never an answer
  /**
   * **Validates: Requirements 5.5, 20.2**
   */
  it('Property 11: six or more records give incomplete from the reader', () => {
    fc.assert(
      fc.property(fc.array(withId, { minLength: LIMIT, maxLength: 12 }), (records) => {
        expect(readCandidates(wrap(records), ['a'], LIMIT)).toEqual({ kind: 'incomplete' });
        expect(readFeedReply(wrap(records), pittsburgh)).toEqual({ kind: 'incomplete' });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 11: A cut-short candidate list is never an answer
  /**
   * **Validates: Requirements 5.5, 20.2**
   */
  it('Property 11: lookup gives could-not-confirm-unique-match with no class, whatever the rows say', async () => {
    const status = fc.constantFrom('NOT LEAD', 'LEAD', 'UNKNOWN', 'x', null);
    const row = fc.record({
      PROPERTYADDRESS: fc.constantFrom('GRANT ST', 'OTHER ST'),
      PROPERTYHOUSENUM: fc.constantFrom('414', '1'),
      PROPERTYZIP: fc.constant('15219'),
      _id: fc.nat(),
      public_status: status,
      private_status: status,
    });
    // The City-County Building, a public building.
    const match = {
      matchedAddress: '414 GRANT ST, PITTSBURGH, PA, 15219',
      addressComponents: { streetName: 'GRANT', suffixType: 'ST', city: 'PITTSBURGH', state: 'PA', zip: '15219' },
    };
    const geocoderHost = new URL(GEOCODER_URL).host;
    const ckanHost = new URL(pittsburgh.endpoint).host;
    await fc.assert(
      fc.asyncProperty(fc.array(row, { minLength: LIMIT, maxLength: 9 }), async (records) => {
        const fake = createFakeFetch((url): Scripted | undefined => {
          if (url.host === geocoderHost) return { json: { result: { addressMatches: [match] } } };
          if (url.host === ckanHost) return { json: wrap(records) };
          return undefined;
        });
        const result = await lookup(pittsburgh, '414 Grant St, Pittsburgh, PA 15219', { fetch: fake.fetch });
        expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
        expect(Object.keys(result)).toEqual(['state']);
        expect(fake.urls.filter((u) => u.startsWith(GEOCODER_URL))).toHaveLength(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  // Feature: ckan-pittsburgh, Property 12: A count is accepted only as an exact whole number
  /**
   * **Validates: Requirements 9.7, 10.2**
   */
  it('Property 12: readWholeNumber accepts only whole JSON numbers from 0 to 2^53 - 1', () => {
    const anyValue = fc.oneof(
      fc.jsonValue({ maxDepth: 2 }),
      fc.double({ noNaN: false }),
      fc.integer({ min: -3, max: 3 }),
      fc.constantFrom<unknown>(-0, 0, NaN, Infinity, -Infinity, 9007199254740991, 9007199254740992, -9007199254740991, 0.5, undefined, 1n),
      fc.nat({ max: 9007199254740991 }),
    );
    fc.assert(
      fc.property(anyValue, (value) => {
        const wanted =
          typeof value === 'number' &&
          Number.isFinite(value) &&
          Math.floor(value) === value &&
          value >= 0 &&
          value <= 9007199254740991 &&
          !Object.is(value, -0);
        expect(readWholeNumber(value)).toBe(wanted ? value : null);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 12: A count is accepted only as an exact whole number
  /**
   * **Validates: Requirements 9.7, 10.2**
   */
  it('Property 12: a count reply is one record with an n key holding a whole number', () => {
    const nValue = fc.oneof(
      fc.nat({ max: 9007199254740991 }),
      fc.jsonValue({ maxDepth: 2 }),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      fc.constantFrom<unknown>(-1, 1.5, '5', null, true, [], {}),
    );
    fc.assert(
      fc.property(nValue, plainObject, fc.integer({ min: 0, max: 3 }), (n, other, extraRows) => {
        const single = JSON.parse(JSON.stringify(wrap([{ ...other, n }]))) as unknown;
        const whole = readWholeNumber(JSON.parse(JSON.stringify({ n })).n);
        const read = readCount(single);
        if (whole === null) expect(read).toEqual({ kind: 'bad-count' });
        else expect(read).toEqual({ kind: 'count', count: whole });

        const noN = { ...other };
        delete noN.n;
        expect(readCount(wrap([noN]))).toEqual({ kind: 'failed', reason: 'bad-shape' });
        const several = [{ n: 1 }, ...Array.from({ length: extraRows }, () => ({ n: 2 }))];
        if (several.length !== 1) expect(readCount(wrap(several))).toEqual({ kind: 'failed', reason: 'bad-shape' });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 12: A count is accepted only as an exact whole number
  /**
   * **Validates: Requirements 9.7, 10.2**
   */
  it('Property 12: a group whose n reads null is refused as bad-count by the census and the Crosscheck', async () => {
    const badN = fc.constantFrom<unknown>('5', 1.5, -1, null, true, [], {}, 'x');
    const ckanWhole = wholeLineCkan();
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: 3 }), badN, fc.nat({ max: 3 }), async (before, bad, after) => {
        const records = [
          ...Array.from({ length: before }, () => ({ n: 1 })),
          { n: bad },
          ...Array.from({ length: after }, () => ({ n: 1 })),
        ];
        const fake = createFakeFetch(() => ({ json: wrap(records) }));
        for (const spec of [ckanWhole, pittsburgh]) {
          const error = await census(spec, { fetch: fake.fetch }).then(
            () => undefined,
            (e: unknown) => e,
          );
          expect(error).toBeInstanceOf(CensusError);
          expect((error as CensusError).kind).toBe('bad-count');
        }
        const run = await runCrosscheck('pittsburgh', () => ({ json: wrap(records) }));
        expect(run.err).toEqual(['error: bad-count']);
        expect(run.out).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});

function wholeLineCkan(): SourceSpec {
  const { utilitySide: _u, homeSide: _h, ...rest } = pittsburgh;
  return { ...rest, wholeLine: { field: 'public_status', classMap: { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' } } };
}

function sideOnlyOf(base: SourceSpec): SourceSpec {
  const { wholeLine: _w, utilitySide: _u, homeSide: _h, ...rest } = base;
  return {
    ...rest,
    utilitySide: { official: { field: 'UTIL_SIDE', classMap: { Lead: 'lead' } } },
    homeSide: { official: { field: 'HOME_SIDE', classMap: { Lead: 'lead' } } },
  };
}

async function runCrosscheck(key: string, route: () => Scripted) {
  const out: string[] = [];
  const err: string[] = [];
  const fake = createFakeFetch(route);
  const code = await main([key], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });
  return { out, err, code };
}

interface DialectCase {
  name: string;
  key: string;
  base: SourceSpec;
  whole: SourceSpec;
  sides: SourceSpec;
  body: (length: number) => unknown;
}

const CASES: DialectCase[] = [
  {
    name: 'arcgis',
    key: 'detroit',
    base: detroit,
    whole: detroit,
    sides: sideOnlyOf(detroit),
    // ArcGIS sends an explicit null for a blank value and its reader does not fill gaps.
    body: (length) => ({
      features: Array.from({ length }, () => ({
        attributes: {
          FEDERALCLASSIFICATION: null,
          PUBLICMATERIAL: null,
          PRIVATEMATERIAL: null,
          UTIL_SIDE: null,
          HOME_SIDE: null,
          n: 1,
        },
      })),
    }),
  },
  {
    name: 'socrata',
    key: 'nys',
    base: nys,
    whole: nys,
    sides: sideOnlyOf(nys),
    body: (length) => Array.from({ length }, () => ({ n: '1' })),
  },
  {
    name: 'ckan',
    key: 'pittsburgh',
    base: pittsburgh,
    whole: wholeLineCkan(),
    sides: pittsburgh,
    body: (length) => wrap(Array.from({ length }, () => ({ n: 1 }))),
  },
];

describe('group cap', () => {
  // Feature: ckan-pittsburgh, Property 13: The group cap decides complete or truncated
  /**
   * **Validates: Requirements 9.4, 9.5, 9.6**
   */
  it('Property 13: groupCap is 1,000 for ArcGIS and 5,000 for Socrata and CKAN', () => {
    fc.assert(
      fc.property(wideSourceSpec, (spec) => {
        expect(groupCap(spec)).toBe(spec.dialect === 'arcgis' ? 1000 : 5000);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: ckan-pittsburgh, Property 13: The group cap decides complete or truncated
  /**
   * **Validates: Requirements 9.4, 9.5, 9.6, 10.2**
   */
  it('Property 13: a list longer than the cap is truncated in the feed, the census, the side-only census and the Crosscheck', async () => {
    const lengthFor = (c: DialectCase) => {
      const cap = groupCap(c.base);
      return fc.oneof(fc.integer({ min: 0, max: 6 }), fc.integer({ min: cap - 2, max: cap + 2 }), fc.integer({ min: 0, max: cap + 2 }));
    };
    const scenario = fc.constantFrom(...CASES).chain((c) => lengthFor(c).map((length) => ({ c, length })));
    await fc.assert(
      fc.asyncProperty(scenario, async ({ c, length }) => {
        const truncated = length > groupCap(c.base);
        const fake = createFakeFetch(() => ({ json: c.body(length) }));
        const deps = { fetch: fake.fetch };

        const parts = await queryPartGroups(c.sides, deps);
        expect(parts.kind).toBe(truncated ? 'truncated' : 'groups');
        const wholeLine = await queryGroupedCounts(c.whole, deps);
        expect(wholeLine.kind).toBe(truncated ? 'truncated' : 'groups');

        for (const spec of [c.whole, c.sides]) {
          const error = await census(spec, deps).then(
            () => undefined,
            (e: unknown) => e,
          );
          if (truncated) {
            expect(error).toBeInstanceOf(CensusError);
            expect((error as CensusError).kind).toBe('too-many-groups');
          } else {
            expect(error).toBeUndefined();
          }
        }

        const run = await runCrosscheck(c.key, () => ({ json: c.body(length) }));
        if (truncated) {
          expect(run.err).toEqual(['error: too-many-groups']);
          expect(run.out).toEqual([]);
          expect(run.code).toBe(1);
        } else {
          expect(run.err).toEqual([]);
          expect(run.out.some((line) => line.startsWith('rows total'))).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 600_000);
});
