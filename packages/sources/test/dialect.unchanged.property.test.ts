// Does not cover: the ckan dialect, the lookup flow after a reply, or timeouts and headers.
// The reference below is a hand copy of the 0.5.0 ArcGIS and Socrata code, not an import.
// The one change since 0.5.0 is the row id: candidate requests ask for it and candidate rows carry it.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as arcgis from '../src/dialects/arcgis.js';
import * as socrata from '../src/dialects/socrata.js';
import {
  groupCap,
  queryAddressAt,
  queryCandidates,
  queryCount,
  queryLayerEditDate,
  ROW_ID_PROPERTY,
} from '../src/feed.js';
import { assertValidSpec } from '../src/spec.js';
import { buildSampleWhere } from '../src/where.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { allowedText, extendedSourceSpec, specFieldName } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALL = '1=1';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function qs(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

const ref = {
  arcgis: {
    attributesOf(features: unknown): Obj[] | null {
      if (!Array.isArray(features)) return null;
      const out: Obj[] = [];
      for (const f of features) {
        if (!isObj(f) || !isObj(f.attributes)) return null;
        out.push(f.attributes);
      }
      return out;
    },
    hasError: (b: Obj): boolean => 'error' in b && b.error !== undefined && b.error !== null,
    candidateUrl: (s: SourceSpec, where: string, fields: readonly string[], limit: number) =>
      `${s.endpoint}/query?${qs({ f: 'json', where, outFields: [...new Set([...fields, 'OBJECTID'])].join(','), returnGeometry: 'false', orderByFields: 'OBJECTID', resultRecordCount: String(limit) })}`,
    groupedUrl: (s: SourceSpec, fields: readonly string[]) =>
      `${s.endpoint}/query?${qs({
        f: 'json',
        where: ALL,
        returnGeometry: 'false',
        groupByFieldsForStatistics: fields.join(','),
        outStatistics: JSON.stringify([{ statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' }]),
      })}`,
    countUrl: (s: SourceSpec, where: string | undefined) =>
      `${s.endpoint}/query?${qs({ f: 'json', where: where ?? ALL, returnCountOnly: 'true' })}`,
    addressAtUrl: (s: SourceSpec, index: number, where: string) =>
      `${s.endpoint}/query?${qs({ f: 'json', where, outFields: s.addressField, returnGeometry: 'false', orderByFields: 'OBJECTID', resultOffset: String(index), resultRecordCount: '1' })}`,
    recordDateUrl: (s: SourceSpec) => `${s.endpoint}?f=json`,
    readCandidates(body: unknown, limit: number): unknown {
      if (!isObj(body)) return { kind: 'failed', reason: 'bad-shape' };
      if (ref.arcgis.hasError(body)) return { kind: 'error' };
      const rows = ref.arcgis.attributesOf(body.features);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      const withIds: Obj[] = [];
      for (const r of rows) {
        const id = r.OBJECTID;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || Object.is(id, -0)) {
          return { kind: 'failed', reason: 'bad-shape' };
        }
        withIds.push({ ...r, [ROW_ID_PROPERTY]: String(id) });
      }
      if (body.exceededTransferLimit === true || rows.length >= limit) return { kind: 'incomplete' };
      return { kind: 'rows', rows: withIds };
    },
    readGroups(body: unknown): unknown {
      if (!isObj(body)) return { kind: 'failed', reason: 'bad-shape' };
      if (ref.arcgis.hasError(body)) return { kind: 'error' };
      const rows = ref.arcgis.attributesOf(body.features);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      return { kind: 'rows', rows, serverCut: body.exceededTransferLimit === true };
    },
    readCount(body: unknown): unknown {
      if (!isObj(body)) return { kind: 'failed', reason: 'bad-shape' };
      if (ref.arcgis.hasError(body)) return { kind: 'error' };
      const c = body.count;
      if (typeof c !== 'number' || !Number.isInteger(c) || c < 0) return { kind: 'bad-count' };
      return { kind: 'count', count: c };
    },
    readAddressAt(s: SourceSpec, body: unknown): unknown {
      if (!isObj(body)) return { kind: 'failed', reason: 'bad-shape' };
      if (ref.arcgis.hasError(body)) return { kind: 'error' };
      const rows = ref.arcgis.attributesOf(body.features);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      const row = rows[0];
      if (row === undefined) return { kind: 'none' };
      const a = row[s.addressField];
      return { kind: 'address', address: typeof a === 'string' ? a : null, zip: null };
    },
    readRecordDate(body: unknown): unknown {
      if (!isObj(body)) return { kind: 'value', value: undefined };
      if (ref.arcgis.hasError(body)) return { kind: 'error' };
      const info = body.editingInfo;
      return { kind: 'value', value: isObj(info) ? info.dataLastEditDate : undefined };
    },
  },
  socrata: {
    rowsOf(body: unknown): Obj[] | null {
      if (!Array.isArray(body)) return null;
      const out: Obj[] = [];
      for (const r of body) {
        if (!isObj(r)) return null;
        out.push(r);
      }
      return out;
    },
    completeRow(raw: Obj, fields: readonly string[]): Obj {
      const out: Obj = {};
      for (const f of fields) out[f] = Object.hasOwn(raw, f) ? raw[f] : null;
      return out;
    },
    textCount(v: unknown): number | null {
      if (typeof v !== 'string' || !/^(0|[1-9][0-9]*)$/.test(v)) return null;
      const n = Number(v);
      return Number.isSafeInteger(n) ? n : null;
    },
    candidateUrl: (s: SourceSpec, where: string, fields: readonly string[], limit: number) =>
      `${s.endpoint}?${qs({ $select: [':id', ...fields].join(','), $where: where, $limit: String(limit) })}`,
    groupedUrl(s: SourceSpec, fields: readonly string[], cap: number) {
      const list = fields.join(',');
      return `${s.endpoint}?${qs({ $select: `${list},count(*) as n`, $group: list, $order: list, $limit: String(cap + 1) })}`;
    },
    countUrl(s: SourceSpec, where: string | undefined) {
      const p: Record<string, string> = { $select: 'count(*) as n' };
      if (where !== undefined && where !== ALL) p.$where = where;
      return `${s.endpoint}?${qs(p)}`;
    },
    addressAtUrl(s: SourceSpec, index: number, where: string) {
      const p: Record<string, string> = { $select: ':id' };
      if (where !== ALL) p.$where = where;
      p.$order = ':id';
      p.$offset = String(index);
      p.$limit = '1';
      return `${s.endpoint}?${qs(p)}`;
    },
    addressByIdUrl(s: SourceSpec, quoted: string) {
      const select = s.zipField === undefined ? s.addressField : `${s.addressField},${s.zipField}`;
      return `${s.endpoint}?${qs({ $select: select, $where: `:id = ${quoted}`, $limit: '1' })}`;
    },
    recordDateUrl(s: SourceSpec) {
      const id = new URL(s.endpoint).pathname.split('/').pop()?.replace(/\.json$/, '') ?? '';
      return new URL(`/api/views/${id}.json`, s.endpoint).toString();
    },
    readCandidates(body: unknown, fields: readonly string[], limit: number): unknown {
      const rows = ref.socrata.rowsOf(body);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      for (const r of rows) {
        const id = r[':id'];
        if (typeof id !== 'string' || id === '') return { kind: 'failed', reason: 'bad-shape' };
      }
      if (rows.length >= limit) return { kind: 'incomplete' };
      return {
        kind: 'rows',
        rows: rows.map((r) => ({ ...ref.socrata.completeRow(r, fields), [ROW_ID_PROPERTY]: r[':id'] })),
      };
    },
    readGroups(body: unknown, fields: readonly string[]): unknown {
      const rows = ref.socrata.rowsOf(body);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      return {
        kind: 'rows',
        rows: rows.map((r) => ({ ...ref.socrata.completeRow(r, fields), n: ref.socrata.textCount(r.n) })),
        serverCut: false,
      };
    },
    readCount(body: unknown): unknown {
      const rows = ref.socrata.rowsOf(body);
      if (rows === null || rows.length !== 1) return { kind: 'failed', reason: 'bad-shape' };
      const row = rows[0];
      if (row === undefined || !Object.hasOwn(row, 'n')) return { kind: 'failed', reason: 'bad-shape' };
      const n = ref.socrata.textCount(row.n);
      return n === null ? { kind: 'bad-count' } : { kind: 'count', count: n };
    },
    readAddressAt(body: unknown): unknown {
      const rows = ref.socrata.rowsOf(body);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      const row = rows[0];
      if (row === undefined) return { kind: 'none' };
      const id = row[':id'];
      // The real quoting rule is shared code that this task does not change, so only the shape is compared.
      return typeof id === 'string' ? { idText: id } : { kind: 'unresolved' };
    },
    readAddressById(s: SourceSpec, body: unknown): unknown {
      const rows = ref.socrata.rowsOf(body);
      if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
      const row = rows[0];
      if (rows.length !== 1 || row === undefined) return { kind: 'unresolved' };
      const a = row[s.addressField];
      const z = s.zipField === undefined ? undefined : row[s.zipField];
      return { kind: 'address', address: typeof a === 'string' ? a : null, zip: typeof z === 'string' ? z : null };
    },
    readRecordDate(body: unknown): unknown {
      return { kind: 'value', value: isObj(body) ? body.rowsUpdatedAt : undefined };
    },
  },
};

function refFields(s: SourceSpec): string[] {
  const parts = [
    s.wholeLine,
    s.utilitySide?.official,
    ...(s.utilitySide?.raiseOnly ?? []),
    s.homeSide?.official,
    ...(s.homeSide?.raiseOnly ?? []),
  ]
    .filter((p) => p !== undefined)
    .map((p) => p.field);
  const names = [s.addressField, ...new Set(parts)];
  if (s.asOf.kind === 'row-field') names.push(s.asOf.field);
  if (s.cityField !== undefined) names.push(s.cityField);
  if (s.zipField !== undefined) names.push(s.zipField);
  if (s.houseNumberField !== undefined) names.push(s.houseNumberField);
  return [...new Set(names)];
}

const spec: fc.Arbitrary<SourceSpec> = extendedSourceSpec;

const leaf: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -5, max: 5000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.string({ maxLength: 12 }),
  fc.constantFrom('0', '7', '12', '007', '1e3', '-1', '1.5', ' 3', '9007199254740993', ':id'),
);

const keyPool = ['n', 'x', 'y', 'OBJECTID', ':id', 'addr', 'zip'];

function object(spec_?: SourceSpec): fc.Arbitrary<Obj> {
  const keys = spec_ === undefined ? keyPool : [...keyPool, ...refFields(spec_)];
  return fc.dictionary(fc.constantFrom(...keys), leaf, { maxKeys: 6 });
}

function bodies(s: SourceSpec): fc.Arbitrary<unknown> {
  // Half the rows carry a well-formed id in both dialects' forms, so the rows outcome is reached often.
  const row = fc.oneof(
    object(s),
    fc
      .tuple(object(s), fc.nat(), fc.string({ minLength: 1, maxLength: 6 }))
      .map(([o, n, text]) => ({ ...o, OBJECTID: n, ':id': text })),
  );
  const feature = fc.oneof(
    row.map((attributes) => ({ attributes })),
    leaf,
    fc.constant({}),
    fc.constant({ attributes: [] }),
  );
  return fc.oneof(
    fc.jsonValue(),
    fc.array(fc.oneof(row, leaf), { maxLength: 8 }),
    fc.record(
      {
        features: fc.oneof(fc.array(feature, { maxLength: 8 }), leaf),
        exceededTransferLimit: fc.oneof(fc.boolean(), leaf),
        error: fc.oneof(fc.constant(null), fc.constant(undefined), fc.constant({ code: 400 }), leaf),
        count: leaf,
        editingInfo: fc.oneof(row.map((r) => ({ dataLastEditDate: 'n' in r ? r.n : undefined })), leaf),
        rowsUpdatedAt: leaf,
      },
      { requiredKeys: [] },
    ),
  );
}

const withSpec = <T>(make: (s: SourceSpec) => fc.Arbitrary<T>): fc.Arbitrary<[SourceSpec, T]> =>
  spec.chain((s) => make(s).map((t): [SourceSpec, T] => [s, t]));

const whereText = fc.oneof(fc.constant(ALL), allowedText({ maxLength: 20 }));
const limitNumber = fc.integer({ min: 1, max: 6000 });
const indexNumber = fc.integer({ min: 0, max: 2 ** 40 });

describe('earlier dialects behave as in 0.5.0', () => {
  it('request URLs equal the reference', () => {
    // Feature: ckan-pittsburgh, Property 22: The earlier dialects behave as in 0.5.0
    // **Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**
    fc.assert(
      fc.property(
        spec,
        whereText,
        fc.option(whereText, { nil: undefined }),
        limitNumber,
        indexNumber,
        fc.array(specFieldName, { maxLength: 5 }),
        (s, where, optWhere, limit, index, fields) => {
          if (s.dialect === 'arcgis') {
            expect(arcgis.candidateUrl(s, where, fields, limit)).toBe(ref.arcgis.candidateUrl(s, where, fields, limit));
            expect(arcgis.groupedUrl(s, fields, limit)).toBe(ref.arcgis.groupedUrl(s, fields));
            expect(arcgis.countUrl(s, optWhere)).toBe(ref.arcgis.countUrl(s, optWhere));
            expect(arcgis.addressAtUrl(s, index, where)).toBe(ref.arcgis.addressAtUrl(s, index, where));
            expect(arcgis.recordDateUrl(s)).toBe(ref.arcgis.recordDateUrl(s));
          } else {
            expect(socrata.candidateUrl(s, where, fields, limit)).toBe(ref.socrata.candidateUrl(s, where, fields, limit));
            expect(socrata.groupedUrl(s, fields, limit)).toBe(ref.socrata.groupedUrl(s, fields, limit));
            expect(socrata.countUrl(s, optWhere)).toBe(ref.socrata.countUrl(s, optWhere));
            expect(socrata.addressAtUrl(s, index, where)).toBe(ref.socrata.addressAtUrl(s, index, where));
            expect(socrata.addressByIdUrl(s, `'${where}'`)).toBe(ref.socrata.addressByIdUrl(s, `'${where}'`));
            expect(socrata.recordDateUrl(s)).toBe(ref.socrata.recordDateUrl(s));
          }
          expect(groupCap(s)).toBe(s.dialect === 'arcgis' ? 1000 : 5000);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('reply outcomes equal the reference', () => {
    // Feature: ckan-pittsburgh, Property 22: The earlier dialects behave as in 0.5.0
    // **Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**
    fc.assert(
      fc.property(withSpec(bodies), limitNumber, ([s, body], limit) => {
        const fields = refFields(s);
        if (s.dialect === 'arcgis') {
          expect(arcgis.readCandidates(body, fields, limit)).toEqual(ref.arcgis.readCandidates(body, limit));
          expect(arcgis.readGroups(body, fields)).toEqual(ref.arcgis.readGroups(body));
          expect(arcgis.readCount(body)).toEqual(ref.arcgis.readCount(body));
          expect(arcgis.readAddressAt(s, body)).toEqual(ref.arcgis.readAddressAt(s, body));
          expect(arcgis.readRecordDate(body)).toEqual(ref.arcgis.readRecordDate(body));
        } else {
          expect(socrata.readCandidates(body, fields, limit)).toEqual(ref.socrata.readCandidates(body, fields, limit));
          expect(socrata.readGroups(body, fields)).toEqual(ref.socrata.readGroups(body, fields));
          expect(socrata.readCount(body)).toEqual(ref.socrata.readCount(body));
          expect(socrata.readAddressById(s, body)).toEqual(ref.socrata.readAddressById(s, body));
          expect(socrata.readRecordDate(body)).toEqual(ref.socrata.readRecordDate(body));
          const first = socrata.readAddressAt(s, body);
          const expected = ref.socrata.readAddressAt(body) as Obj;
          if ('idText' in expected) {
            expect(['row-id', 'unresolved']).toContain(first.kind);
          } else {
            expect(first).toEqual(expected);
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('the feed asks for the same fields and the same URLs as 0.5.0', async () => {
    // Feature: ckan-pittsburgh, Property 22: The earlier dialects behave as in 0.5.0
    // **Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**
    await fc.assert(
      fc.asyncProperty(spec, allowedText({ maxLength: 15 }), indexNumber, async (s, where, index) => {
        const server = createFakeFetch(() => ({ json: {} }));
        const deps = { fetch: server.fetch };
        const build = s.dialect === 'arcgis' ? ref.arcgis : ref.socrata;
        await queryCandidates(s, where, deps);
        await queryCount(s, where, deps);
        await queryLayerEditDate(s, deps);
        expect(server.urls[0]).toBe(build.candidateUrl(s, where, refFields(s), 6));
        expect(server.urls[1]).toBe(build.countUrl(s, where));
        expect(server.urls[2]).toBe(build.recordDateUrl(s));

        const before = server.urls.length;
        const outcome = await queryAddressAt(s, index, deps);
        expect(outcome.kind === 'failed' || outcome.kind === 'error').toBe(true);
        if (outcome.kind === 'failed') {
          // The sample filter is shared code outside this property, so its own output is the input here.
          const sampleWhere = buildSampleWhere(s);
          expect(sampleWhere).not.toBeNull();
          expect(server.urls[before]).toBe(build.addressAtUrl(s, index, sampleWhere as string));
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// 0.5.0 checked every endpoint for text and https, and a Socrata one for its exact plain form.
function referenceAccepts(dialect: 'arcgis' | 'socrata', value: string): boolean {
  if (value === '' || value.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (dialect === 'arcgis') return true;
  if (url.username !== '' || url.password !== '' || url.port !== '' || url.search !== '' || url.hash !== '') return false;
  if (!/^\/resource\/[a-z0-9]{4}-[a-z0-9]{4}\.json$/.test(url.pathname)) return false;
  return value === `${url.protocol}//${url.host}${url.pathname}`;
}

const endpointText: fc.Arbitrary<string> = fc.oneof(
  fc
    .tuple(
      fc.constantFrom('https://', 'http://', 'HTTPS://', 'ftp://', ''),
      fc.constantFrom('data.example.org', 'DATA.example.org', 'data.example.org:443', 'data.example.org:8443', 'u:p@data.example.org', 'example.org'),
      fc.constantFrom(
        '/resource/abcd-1234.json',
        '/resource/ABCD-1234.json',
        '/resource/abcd-1234.json/',
        '/resource/abcd-123.json',
        '/a/../resource/abcd-1234.json',
        '/resource/abcd-1234.csv',
        '/arcgis/rest/services/lead/FeatureServer/0',
        '',
        '/',
      ),
      fc.constantFrom('', '?', '?x=1', '#', '#f'),
    )
    .map((p) => p.join('')),
  fc.string({ maxLength: 40 }),
  fc.constantFrom('', ' https://data.example.org/resource/abcd-1234.json', 'https://data.example.org/resource/abcd-1234.json\n'),
);

describe('the earlier endpoint rules accept and reject the same texts', () => {
  it('assertValidSpec agrees with the 0.5.0 endpoint rule', () => {
    // Feature: ckan-pittsburgh, Property 22: The earlier dialects behave as in 0.5.0
    // **Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**
    fc.assert(
      fc.property(spec, endpointText, (s, endpoint) => {
        const candidate = { ...s, endpoint };
        let accepted = true;
        try {
          assertValidSpec(candidate);
        } catch (error) {
          accepted = false;
          expect((error as { field?: string }).field).toMatch(/^endpoint/);
        }
        expect(accepted).toBe(referenceAccepts(s.dialect as 'arcgis' | 'socrata', endpoint));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
