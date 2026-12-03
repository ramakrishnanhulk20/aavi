// Does not cover the sample, the census or the Crosscheck, and sends no real request.
// Every address is generated at run time. No street address is stored in this file.
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookup } from '../src/index.js';
import type { Answer, SourceSpec } from '../src/types.js';
import { createCkanServer, type CkanFault, type CkanRow } from './helpers/ckanServer.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowStreetAt } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

const GEOCODER_HOST = 'geocoding.geo.census.gov';
const HOST = 'data.example.org';
const RESOURCE = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
const LAST_MODIFIED = '2025-09-23T10:11:12';

const CLASS_MAP = { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' } as const;

function ckanSpec(timeoutMs?: number): SourceSpec {
  return {
    key: 'testcity',
    name: 'Test City Lead Data',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: 'https://example.org/lead',
    dialect: 'ckan',
    endpoint: `https://${HOST}/api/3/action/datastore_search_sql`,
    resource: RESOURCE,
    locality: { state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
    addressField: 'STREET',
    houseNumberField: 'NUM',
    addressPattern: 'split',
    zipField: 'ZIP',
    asOf: { kind: 'layer-edit' },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    utilitySide: { official: { field: 'public_status', classMap: { ...CLASS_MAP } } },
    homeSide: { official: { field: 'private_status', classMap: { ...CLASS_MAP } } },
  };
}

type Status = keyof typeof CLASS_MAP;
const status: fc.Arbitrary<Status> = fc.constantFrom('LEAD', 'NOT LEAD', 'UNKNOWN');
// Lowest index is the most severe, as in the classifier.
const RANK: Record<Status, number> = { LEAD: 0, UNKNOWN: 2, 'NOT LEAD': 3 };
const worst = (list: Status[]): Status => list.reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));

function streetPartOf(visitor: GeneratedMatch): string {
  const c = visitor.addressComponents;
  return [c.preQualifier, c.preDirection, c.preType, c.streetName]
    .filter((p): p is string => typeof p === 'string' && p !== '')
    .join(' ');
}

const numberOf = (visitor: GeneratedMatch): string => visitor.matchedAddress.split(' ')[0] as string;
const otherZip = (zip: string): string => (zip === '00000' ? '00001' : '00000');

interface Wire {
  fetch: typeof fetch;
  geocoderAsks: string[];
  urls: string[];
}

function wire(
  visitor: GeneratedMatch,
  rows: CkanRow[],
  geocoderFor: (asked: string) => GeneratedMatch[],
  opts: { faults?: Partial<Record<'candidates' | 'record-date', CkanFault>>; unfiltered?: boolean; raw?: Scripted & { on: 'candidates' | 'record-date' } } = {},
): Wire {
  const faults: Record<string, CkanFault> = { ...opts.faults };
  if (opts.unfiltered) faults.candidates = 'unfiltered';
  const server = createCkanServer({ leadResource: RESOURCE, leadRows: rows, lastModified: LAST_MODIFIED, faults });
  const geocoderAsks: string[] = [];
  const fake = createFakeFetch((url, call) => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      // The visitor types the Geocoder's own line, so the candidate step runs.
      if (asked === visitor.matchedAddress) return { json: { result: { addressMatches: [visitor] } } };
      geocoderAsks.push(asked);
      return { json: { result: { addressMatches: geocoderFor(asked) } } };
    }
    if (opts.raw !== undefined) {
      const isDate = url.pathname.endsWith('/resource_show');
      if (isDate === (opts.raw.on === 'record-date')) {
        const { on: _on, ...scripted } = opts.raw;
        return scripted;
      }
    }
    return server.route(url, call);
  });
  return { fetch: fake.fetch, geocoderAsks, urls: fake.urls };
}

type RowKind =
  | 'equal'
  | 'differs'
  | 'zero'
  | 'two'
  | 'other-zip'
  | 'blank-zip'
  | 'number-zip'
  | 'blank-number'
  | 'null-street';

const ASKED: readonly RowKind[] = ['equal', 'differs', 'zero', 'two'];
const KEPT_KIND: RowKind = 'equal';
const rowKind: fc.Arbitrary<RowKind> = fc.constantFrom(
  'equal', 'differs', 'zero', 'two', 'other-zip', 'blank-zip', 'number-zip', 'blank-number', 'null-street',
);

function rowFor(kind: RowKind, i: number, zip: string, publicStatus: Status, home: string): CkanRow {
  const row: CkanRow = {
    _id: i + 1,
    NUM: `${i + 1}`,
    STREET: rowStreetAt(home, i),
    ZIP: zip,
    public_status: publicStatus,
    private_status: 'NOT LEAD',
  };
  if (kind === 'other-zip') row.ZIP = otherZip(zip);
  if (kind === 'blank-zip') row.ZIP = '  ';
  if (kind === 'number-zip') row.ZIP = Number(zip);
  if (kind === 'blank-number') row.NUM = ' \t';
  if (kind === 'null-street') row.STREET = null;
  return row;
}

const askedFor = (i: number, zip: string, home: string): string => `${i + 1} ${rowStreetAt(home, i)}, PA ${zip}`;

describe('lookup on a ckan spec', () => {
  it('Property 16: a row is kept only for the visitor ZIP, one Geocoder match and its own address', async () => {
    // Feature: ckan-pittsburgh, Property 16: A CKAN row is kept only for the visitor's ZIP, one Geocoder match, and its own address
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        readableMatch,
        fc.array(fc.tuple(rowKind, status), { minLength: 1, maxLength: 5 }),
        async (visitor, stranger, entries) => {
          const zip = visitor.addressComponents.zip;
          const rows = entries.map(([kind, s], i) => rowFor(kind, i, zip, s, visitor.matchedAddress));
          const byAsk = new Map<string, RowKind>();
          entries.forEach(([kind], i) => byAsk.set(askedFor(i, zip, visitor.matchedAddress), kind));
          const other: GeneratedMatch = { ...stranger, matchedAddress: `${visitor.matchedAddress} X` };

          const w = wire(
            visitor,
            rows,
            (asked) => {
              const kind = byAsk.get(asked);
              if (kind === 'equal') return [visitor];
              if (kind === 'differs') return [other];
              if (kind === 'two') return [visitor, visitor];
              return [];
            },
            { unfiltered: true },
          );
          const result = await lookup(ckanSpec(), visitor.matchedAddress, { fetch: w.fetch });

          // Only rows of the visitor's ZIP with a usable address reach the Geocoder.
          const expectedAsks = entries.flatMap(([kind], i) => (ASKED.includes(kind) ? [askedFor(i, zip, visitor.matchedAddress)] : []));
          expect([...w.geocoderAsks].sort()).toEqual([...expectedAsks].sort());

          const kept = entries.filter(([kind]) => kind === KEPT_KIND).map(([, s]) => s);
          const unconfirmed = entries
            .filter(([kind]) => !ASKED.includes(kind) ? kind !== 'other-zip' : kind === 'zero' || kind === 'two')
            .map(([, s]) => s);

          if (kept.length === 0) {
            expect(result).toEqual({
              state: unconfirmed.length > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
          } else if (unconfirmed.length > 0 && RANK[worst(unconfirmed)] < RANK[worst(kept)]) {
            expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
          } else {
            expect(result.state).toBe('answer');
            const answer = result as Answer;
            expect(answer.recordCount).toBe(kept.length);
            expect(answer.class).toBe(CLASS_MAP[worst(kept)]);
            expect(answer.matchedAddress).toBe(visitor.matchedAddress);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 16: the same house in two ZIPs gives an answer from the visitor ZIP only', async () => {
    // Feature: ckan-pittsburgh, Property 16: A CKAN row is kept only for the visitor's ZIP, one Geocoder match, and its own address
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(fc.tuple(fc.constantFrom('same', 'other-zip', 'other-number'), status), { minLength: 1, maxLength: 5 }),
        async (visitor, entries) => {
          const zip = visitor.addressComponents.zip;
          const number = numberOf(visitor);
          const street = streetPartOf(visitor);
          const rows = entries.map(([kind, s], i) => ({
            _id: i + 1,
            NUM: kind === 'other-number' ? `${number}9` : number,
            STREET: street,
            ZIP: kind === 'other-zip' ? otherZip(zip) : zip,
            public_status: s,
            private_status: 'NOT LEAD',
          }));
          const w = wire(visitor, rows, () => [visitor]);
          const result = await lookup(ckanSpec(), visitor.matchedAddress, { fetch: w.fetch });

          const same = entries.filter(([kind]) => kind === 'same').map(([, s]) => s);
          if (same.length === 0) {
            expect(result).toEqual({ state: 'no-exact-match' });
            return;
          }
          expect(result.state).toBe('answer');
          const answer = result as Answer;
          expect(answer.recordCount).toBe(same.length);
          expect(answer.class).toBe(CLASS_MAP[worst(same)]);
          for (const asked of w.geocoderAsks) expect(asked).toBe(`${number} ${street}, PA ${zip}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const CANDIDATE_FAULTS: ReadonlyArray<{ name: string; fault?: CkanFault; raw?: Scripted }> = [
  { name: 'http 409', fault: 'http-409' },
  { name: 'http 404', fault: 'http-404' },
  { name: 'http 500', fault: 'http-500' },
  { name: 'invalid json', fault: 'bad-body' },
  { name: 'oversize body', raw: { fault: 'oversize-body' } },
  { name: 'success not true', fault: { json: { success: false, result: { records: [] } } } },
  { name: 'success as text', fault: { json: { success: 'true', result: { records: [] } } } },
  { name: 'missing records', fault: { json: { success: true, result: {} } } },
  { name: 'records not an array', fault: { json: { success: true, result: { records: {} } } } },
  { name: 'element is null', fault: { json: { success: true, result: { records: [null] } } } },
  { name: 'element is text', fault: { json: { success: true, result: { records: ['x'] } } } },
  { name: 'element is an array', fault: { json: { success: true, result: { records: [[]] } } } },
];

const DATE_FAULTS: ReadonlyArray<{ name: string; fault?: CkanFault; raw?: Scripted }> = [
  { name: 'http 404', fault: 'http-404' },
  { name: 'http 500', fault: 'http-500' },
  { name: 'invalid json', fault: 'bad-body' },
  { name: 'oversize body', raw: { fault: 'oversize-body' } },
  { name: 'success not true', fault: { json: { success: false } } },
  { name: 'missing result', fault: { json: { success: true } } },
];

describe('failures on a ckan spec', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const oneRow = (visitor: GeneratedMatch, s: Status): CkanRow => ({
    _id: 1,
    NUM: numberOf(visitor),
    STREET: streetPartOf(visitor),
    ZIP: visitor.addressComponents.zip,
    public_status: s,
    private_status: 'NOT LEAD',
  });

  it('Property 20: any single candidate fault is a named non-answer with no class', async () => {
    // Feature: ckan-pittsburgh, Property 20: Every failure is a named non-answer with no class
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    await fc.assert(
      fc.asyncProperty(readableMatch, status, fc.constantFrom(...CANDIDATE_FAULTS), async (visitor, s, f) => {
        const w = wire(visitor, [oneRow(visitor, s)], () => [visitor], {
          ...(f.fault === undefined ? {} : { faults: { candidates: f.fault } }),
          ...(f.raw === undefined ? {} : { raw: { ...f.raw, on: 'candidates' as const } }),
        });
        const result = await lookup(ckanSpec(), visitor.matchedAddress, { fetch: w.fetch });
        expect(result).toEqual({ state: 'source-unavailable' });
        expect(Object.keys(result)).toEqual(['state']);
        const text = JSON.stringify(result);
        expect(text).not.toContain(visitor.matchedAddress);
        expect(text).not.toMatch(/SELECT|success|records|header/i);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 20: a record-date fault keeps the answer with an unavailable date', async () => {
    // Feature: ckan-pittsburgh, Property 20: Every failure is a named non-answer with no class
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    await fc.assert(
      fc.asyncProperty(readableMatch, status, fc.constantFrom(...DATE_FAULTS), async (visitor, s, f) => {
        const w = wire(visitor, [oneRow(visitor, s)], () => [visitor], {
          ...(f.fault === undefined ? {} : { faults: { 'record-date': f.fault } }),
          ...(f.raw === undefined ? {} : { raw: { ...f.raw, on: 'record-date' as const } }),
        });
        const result = await lookup(ckanSpec(), visitor.matchedAddress, { fetch: w.fetch });
        expect(result.state).toBe('answer');
        const answer = result as Answer;
        expect(answer.class).toBe(CLASS_MAP[s]);
        expect(answer.asOf).toBe('date unavailable');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('keeps the record date when the date read works', async () => {
    const visitor = fc.sample(readableMatch, 1)[0] as GeneratedMatch;
    const w = wire(visitor, [oneRow(visitor, 'UNKNOWN')], () => [visitor]);
    const result = await lookup(ckanSpec(), visitor.matchedAddress, { fetch: w.fetch });
    expect(result.state).toBe('answer');
    expect((result as Answer).asOf).toEqual({ date: '2025-09-23', basis: 'dataset last updated' });
  });

  it('Property 20: a timeout on the candidate read is a named non-answer', async () => {
    // Feature: ckan-pittsburgh, Property 20: Every failure is a named non-answer with no class
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    vi.useFakeTimers();
    const visitor = fc.sample(readableMatch, 1)[0] as GeneratedMatch;
    const w = wire(visitor, [oneRow(visitor, 'LEAD')], () => [visitor], { raw: { fault: 'timeout', on: 'candidates' } });
    const pending = lookup(ckanSpec(1000), visitor.matchedAddress, { fetch: w.fetch });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toEqual({ state: 'source-unavailable' });
  });

  it('Property 20: a timeout on the record-date read keeps the answer', async () => {
    // Feature: ckan-pittsburgh, Property 20: Every failure is a named non-answer with no class
    // **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    vi.useFakeTimers();
    const visitor = fc.sample(readableMatch, 1)[0] as GeneratedMatch;
    const w = wire(visitor, [oneRow(visitor, 'LEAD')], () => [visitor], { raw: { fault: 'timeout', on: 'record-date' } });
    const pending = lookup(ckanSpec(1000), visitor.matchedAddress, { fetch: w.fetch });
    await vi.advanceTimersByTimeAsync(1500);
    const result = await pending;
    expect(result.state).toBe('answer');
    expect((result as Answer).asOf).toBe('date unavailable');
  });
});
