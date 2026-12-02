// Does not cover the golden sample-row SQL, the summary text or the other dialects' samples.
// No real request is sent, and every address is generated at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryAddressAt } from '../src/feed.js';
import { runSample, SampleError, sampleInput } from '../src/sample.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { trimmedWhitespace, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { readSql, sqlOf } from './helpers/sqlReader.js';

const GEOCODER_HOST = 'geocoding.geo.census.gov';
const RESOURCE = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';

const CLASS_MAP = { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' } as const;

const spec: SourceSpec = {
  key: 'testcity',
  name: 'Test City Lead Data',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/lead',
  dialect: 'ckan',
  endpoint: 'https://data.example.org/api/3/action/datastore_search_sql',
  resource: RESOURCE,
  locality: { state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
  addressField: 'STREET',
  houseNumberField: 'NUM',
  addressPattern: 'split',
  zipField: 'ZIP',
  asOf: { kind: 'layer-edit' },
  utilitySide: { official: { field: 'public_status', classMap: { ...CLASS_MAP } } },
  homeSide: { official: { field: 'private_status', classMap: { ...CLASS_MAP } } },
};

const ok = (records: unknown[]): Scripted => ({ json: { success: true, result: { fields: [], records } } });

interface Wire {
  deps: Deps;
  ids: number[];
  geocoderAsks: string[];
  kinds: Array<'range' | 'sample-row'>;
}

// The router answers only the two request shapes a sample writes and throws on any other, so a
// stray request fails the test. The Geocoder never matches, so a lookup ends without a second call.
function wire(
  rangeRecords: unknown[],
  rowFor: (id: number) => unknown[],
  draws: number[] = [0],
): Wire {
  const ids: number[] = [];
  const geocoderAsks: string[] = [];
  const kinds: Array<'range' | 'sample-row'> = [];
  const fake = createFakeFetch((url) => {
    if (url.host === GEOCODER_HOST) {
      geocoderAsks.push(url.searchParams.get('address') ?? '');
      return { json: { result: { addressMatches: [] } } };
    }
    const sql = sqlOf(url);
    if (sql === null) throw new Error('sample test: a request needs exactly one sql parameter');
    const masked = readSql(sql).masked;
    if (/\bmin\(/.test(masked)) {
      kinds.push('range');
      return ok(rangeRecords);
    }
    const id = /l\."_id" = (\d+)/.exec(masked);
    if (id === null) throw new Error(`sample test: unexpected request: ${masked}`);
    kinds.push('sample-row');
    ids.push(Number(id[1]));
    return ok(rowFor(Number(id[1])));
  });
  let at = 0;
  const randomInt = (max: number): number => (draws[at++ % draws.length] as number) % max;
  return { deps: { fetch: fake.fetch, randomInt }, ids, geocoderAsks, kinds };
}

const wholeBounds: fc.Arbitrary<{ lo: number; hi: number }> = fc.oneof(
  fc.integer({ min: 0, max: 300 }).chain((lo) => fc.integer({ min: lo, max: lo + 250 }).map((hi) => ({ lo, hi }))),
  fc
    .integer({ min: 0, max: 2 ** 40 })
    .chain((lo) => fc.integer({ min: lo, max: lo + 2 ** 40 }).map((hi) => ({ lo, hi }))),
);

describe('the ckan sample', () => {
  it('Property 17: sample ids are distinct whole numbers inside the measured range', async () => {
    // Feature: ckan-pittsburgh, Property 17: Sample ids are distinct whole numbers inside the measured range
    // **Validates: Requirements 11.2, 11.3, 11.4, 19.7**
    await fc.assert(
      fc.asyncProperty(
        wholeBounds,
        fc.integer({ min: 1, max: 100 }),
        fc.array(fc.integer({ min: 0, max: 2 ** 48 }), { minLength: 1, maxLength: 20 }),
        async ({ lo, hi }, count, draws) => {
          const w = wire([{ lo, hi }], () => [], draws);
          const summary = await runSample(spec, count, w.deps);
          const size = hi - lo + 1;
          expect(w.kinds[0]).toBe('range');
          expect(w.kinds.filter((k) => k === 'range')).toHaveLength(1);
          expect(w.ids).toHaveLength(Math.min(count, size));
          expect(new Set(w.ids).size).toBe(w.ids.length);
          for (const id of w.ids) {
            expect(Number.isSafeInteger(id)).toBe(true);
            expect(id).toBeGreaterThanOrEqual(lo);
            expect(id).toBeLessThanOrEqual(hi);
          }
          expect(summary.unresolved).toBe(w.ids.length);
          expect(w.geocoderAsks).toHaveLength(0);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  const badRange: fc.Arbitrary<unknown[]> = fc.oneof(
    fc.constant([] as unknown[]),
    fc.array(fc.constant({ lo: 1, hi: 2 }), { minLength: 2, maxLength: 3 }),
    fc.constant([{}] as unknown[]),
    fc.constant([{ lo: 1 }] as unknown[]),
    fc.constant([{ hi: 1 }] as unknown[]),
    fc.tuple(fc.integer({ min: 1, max: 1000 }), fc.integer({ min: 1, max: 1000 })).map(([a, b]) => [{ lo: a + b, hi: a }]),
    fc
      .tuple(
        fc.oneof(
          fc.constant(null),
          fc.constant('3'),
          fc.constant(1.5),
          fc.constant(-1),
          fc.constant(Number.NaN),
          fc.constant(2 ** 60),
          fc.constant(true),
        ),
        fc.boolean(),
      )
      .map(([bad, onLo]) => [onLo ? { lo: bad, hi: 5 } : { lo: 0, hi: bad }]),
  );

  it('Property 17: a bad range reply stops the sample with a named failure and no lookup', async () => {
    // Feature: ckan-pittsburgh, Property 17: Sample ids are distinct whole numbers inside the measured range
    // **Validates: Requirements 11.2, 11.3, 11.4, 19.7**
    await fc.assert(
      fc.asyncProperty(badRange, fc.integer({ min: 1, max: 100 }), async (records, count) => {
        const w = wire(records, () => []);
        const error = await runSample(spec, count, w.deps).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(SampleError);
        expect(['bad-shape', 'bad-range']).toContain((error as SampleError).kind);
        expect(w.kinds).toEqual(['range']);
        expect(w.ids).toHaveLength(0);
        expect(w.geocoderAsks).toHaveLength(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 17: an index outside the range sends no request, and one inside sends its id', async () => {
    // Feature: ckan-pittsburgh, Property 17: Sample ids are distinct whole numbers inside the measured range
    // **Validates: Requirements 11.2, 11.3, 11.4, 19.7**
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 1, max: 1000 }),
        fc.oneof(
          fc.integer({ min: -1000, max: -1 }),
          fc.integer({ min: 0, max: 1000 }).map((n) => n + 1000),
          fc.constantFrom(1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53),
        ),
        fc.nat({ max: 999 }),
        async (first, size, outside, inside) => {
          const out = wire([], () => []);
          const refused = await queryAddressAt(spec, outside, out.deps, { kind: 'space', size, first } as never);
          // An index of size or more is outside whatever the size is, since outside >= 1000 >= size.
          expect(refused).toEqual({ kind: 'error' });
          expect(out.kinds).toHaveLength(0);

          const inn = wire([], () => []);
          const index = inside % size;
          await queryAddressAt(spec, index, inn.deps, { kind: 'space', size, first } as never);
          expect(inn.ids).toEqual([first + index]);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  type Part = { kind: 'good'; value: string } | { kind: 'bad'; value: unknown };
  const goodPart: fc.Arbitrary<Part> = fc
    .tuple(trimmedWhitespace, word, trimmedWhitespace)
    .map(([a, w, b]) => ({ kind: 'good', value: `${a}${w}${b}` }));
  const badPart: fc.Arbitrary<Part> = fc
    .oneof(
      trimmedWhitespace.map((s) => s === '' ? ' ' : s),
      fc.constant(null),
      fc.integer(),
      fc.constant(true),
      fc.constant({}),
      fc.constant(['x']),
    )
    .map((value) => ({ kind: 'bad', value }));
  const anyPart: fc.Arbitrary<Part> = fc.oneof(goodPart, badPart);

  const cut = (s: string): string => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');

  it('Property 18: a row that cannot be typed is unresolved and never looked up', async () => {
    // Feature: ckan-pittsburgh, Property 18: A sampled row that cannot be typed is unresolved and never looked up
    // **Validates: Requirements 11.6, 11.7, 19.7**
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        anyPart,
        anyPart,
        anyPart,
        fc.integer({ min: 0, max: 5000 }),
        async (hasRecord, num, street, zip, id) => {
          const row = { NUM: num.value, STREET: street.value, ZIP: zip.value };
          const w = wire([{ lo: id, hi: id }], () => (hasRecord ? [row] : []));
          const summary = await runSample(spec, 1, w.deps);
          expect(w.ids).toEqual([id]);
          const typable = hasRecord && num.kind === 'good' && street.kind === 'good' && zip.kind === 'good';
          if (!typable) {
            expect(summary.unresolved).toBe(1);
            expect(summary.selected).toBe(0);
            expect(w.geocoderAsks).toHaveLength(0);
            return;
          }
          expect(summary.unresolved).toBe(0);
          expect(summary.selected).toBe(1);
          expect(w.geocoderAsks).toEqual([`${cut(num.value as string)} ${cut(street.value as string)}, PA ${cut(zip.value as string)}`]);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 18: sampleInput builds the text from the row ZIP and refuses a missing or blank ZIP', () => {
    // Feature: ckan-pittsburgh, Property 18: A sampled row that cannot be typed is unresolved and never looked up
    // **Validates: Requirements 11.6, 11.7**
    fc.assert(
      fc.property(
        word,
        trimmedWhitespace,
        word,
        trimmedWhitespace,
        fc.oneof(fc.constant(null), trimmedWhitespace),
        (address, before, zip, after, blank) => {
          expect(sampleInput(spec, { address, zip: `${before}${zip}${after}` })).toBe(`${address}, PA ${zip}`);
          expect(sampleInput(spec, { address, zip: blank })).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
