// Does not cover the Socrata dialect, the network guard, or any live ArcGIS server.
// The reference functions below are a hand copy of the 0.4.0 ArcGIS builders and readers,
// with the one change since: candidate requests ask for OBJECTID and each returned row carries it.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import * as arcgis from '../src/dialects/arcgis.js';
import { queryCandidates, ROW_ID_PROPERTY } from '../src/feed.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const REF_MATCH_ALL = '1=1';

function refIsObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function refQuery(endpoint: string, params: Record<string, string>): string {
  return `${endpoint}/query?${new URLSearchParams(params).toString()}`;
}

function refHasError(body: Record<string, unknown>): boolean {
  return 'error' in body && body.error !== undefined && body.error !== null;
}

function refAttributes(features: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(features)) return null;
  const out: Record<string, unknown>[] = [];
  for (const f of features) {
    if (!refIsObject(f) || !refIsObject(f.attributes)) return null;
    out.push(f.attributes);
  }
  return out;
}

const ref = {
  candidateUrl(endpoint: string, where: string, fields: string[], limit: number): string {
    return refQuery(endpoint, {
      f: 'json',
      where,
      outFields: [...new Set([...fields, 'OBJECTID'])].join(','),
      returnGeometry: 'false',
      orderByFields: 'OBJECTID',
      resultRecordCount: String(limit),
    });
  },
  groupedUrl(endpoint: string, fields: string[]): string {
    return refQuery(endpoint, {
      f: 'json',
      where: REF_MATCH_ALL,
      returnGeometry: 'false',
      groupByFieldsForStatistics: fields.join(','),
      outStatistics: JSON.stringify([
        { statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' },
      ]),
    });
  },
  countUrl(endpoint: string, where: string | undefined): string {
    return refQuery(endpoint, { f: 'json', where: where ?? REF_MATCH_ALL, returnCountOnly: 'true' });
  },
  addressAtUrl(endpoint: string, addressField: string, index: number, where: string): string {
    return refQuery(endpoint, {
      f: 'json',
      where,
      outFields: addressField,
      returnGeometry: 'false',
      orderByFields: 'OBJECTID',
      resultOffset: String(index),
      resultRecordCount: '1',
    });
  },
  recordDateUrl(endpoint: string): string {
    return `${endpoint}?f=json`;
  },
  readCandidates(body: unknown, limit: number): unknown {
    if (!refIsObject(body)) return { kind: 'failed', reason: 'bad-shape' };
    if (refHasError(body)) return { kind: 'error' };
    const rows = refAttributes(body.features);
    if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
    const withIds: Record<string, unknown>[] = [];
    for (const row of rows) {
      const id = row.OBJECTID;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || Object.is(id, -0)) {
        return { kind: 'failed', reason: 'bad-shape' };
      }
      withIds.push({ ...row, [ROW_ID_PROPERTY]: String(id) });
    }
    if (body.exceededTransferLimit === true || rows.length >= limit) return { kind: 'incomplete' };
    return { kind: 'rows', rows: withIds };
  },
  readGroups(body: unknown): unknown {
    if (!refIsObject(body)) return { kind: 'failed', reason: 'bad-shape' };
    if (refHasError(body)) return { kind: 'error' };
    const rows = refAttributes(body.features);
    if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
    return { kind: 'rows', rows, serverCut: body.exceededTransferLimit === true };
  },
  readCount(body: unknown): unknown {
    if (!refIsObject(body)) return { kind: 'failed', reason: 'bad-shape' };
    if (refHasError(body)) return { kind: 'error' };
    const count = body.count;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return { kind: 'bad-count' };
    return { kind: 'count', count };
  },
  readAddressAt(addressField: string, body: unknown): unknown {
    if (!refIsObject(body)) return { kind: 'failed', reason: 'bad-shape' };
    if (refHasError(body)) return { kind: 'error' };
    const rows = refAttributes(body.features);
    if (rows === null) return { kind: 'failed', reason: 'bad-shape' };
    const row = rows[0];
    if (row === undefined) return { kind: 'none' };
    const address = row[addressField];
    return { kind: 'address', address: typeof address === 'string' ? address : null, zip: null };
  },
  readRecordDate(body: unknown): unknown {
    if (!refIsObject(body)) return { kind: 'value', value: undefined };
    if (refHasError(body)) return { kind: 'error' };
    const info = body.editingInfo;
    return { kind: 'value', value: refIsObject(info) ? info.dataLastEditDate : undefined };
  },
  // The 0.4.0 order: address, whole line, utility official, utility raise-only, home official,
  // home raise-only, as-of field, city field. Duplicates drop, first place kept.
  candidateFields(spec: SourceSpec): string[] {
    const names: string[] = [spec.addressField];
    if (spec.wholeLine) names.push(spec.wholeLine.field);
    for (const side of [spec.utilitySide, spec.homeSide]) {
      if (!side) continue;
      if (side.official) names.push(side.official.field);
      for (const p of side.raiseOnly ?? []) names.push(p.field);
    }
    if (spec.asOf.kind === 'row-field') names.push(spec.asOf.field);
    if (spec.cityField !== undefined) names.push(spec.cityField);
    return [...new Set([...names, 'OBJECTID'])];
  },
};

const fieldName = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,10}$/);
const part = fieldName.map((field) => ({ field, classMap: { X: 'unknown' as const } }));
const side = fc.record(
  { official: part, raiseOnly: fc.array(part, { maxLength: 3 }) },
  { requiredKeys: [] },
);

const specArb: fc.Arbitrary<SourceSpec> = fc
  .record(
    {
      endpoint: fc
        .stringMatching(/^[a-z]{1,8}$/)
        .map((h) => `https://${h}.example.com/arcgis/rest/services/Lines/FeatureServer/0`),
      addressField: fieldName,
      cityField: fieldName,
      asOf: fc.oneof(
        fc.constant({ kind: 'none' as const }),
        fc.constant({ kind: 'layer-edit' as const }),
        fieldName.map((field) => ({ kind: 'row-field' as const, field })),
      ),
      wholeLine: part,
      utilitySide: side,
      homeSide: side,
    },
    { requiredKeys: ['endpoint', 'addressField', 'asOf'] },
  )
  .map(
    (r) =>
      ({
        key: 'k',
        name: 'K',
        order: 1,
        testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
        fieldsHash: '0'.repeat(64),
        publisherPage: 'https://example.com',
        dialect: 'arcgis',
        locality: { state: 'XX', stateFips: '99', placeGeoids: ['9900001'] },
        addressPattern: 'prefix',
        ...r,
      }) as SourceSpec,
  );

const text = fc.string({ unit: 'binary', maxLength: 40 });
const fieldList = fc.array(fieldName, { minLength: 1, maxLength: 6 });

const objectId = fc.oneof(
  fc.nat(),
  fc.integer({ min: -3, max: 3 }),
  fc.double(),
  fc.jsonValue(),
  fc.constant(undefined),
);
const attributes = fc
  .tuple(fc.dictionary(fieldName, fc.jsonValue(), { maxKeys: 4 }), objectId)
  .map(([dict, id]) => (id === undefined ? dict : { ...dict, OBJECTID: id }));
const feature = fc.oneof(
  fc.record({ attributes }),
  fc.jsonValue() as fc.Arbitrary<unknown>,
);
const body: fc.Arbitrary<unknown> = fc.oneof(
  fc.jsonValue(),
  fc.anything(),
  fc.record(
    {
      features: fc.oneof(fc.array(feature, { maxLength: 8 }), fc.jsonValue()),
      exceededTransferLimit: fc.oneof(fc.boolean(), fc.jsonValue()),
      error: fc.oneof(fc.constant(null), fc.constant(undefined), fc.jsonValue()),
      count: fc.oneof(fc.integer({ min: -3, max: 1000 }), fc.double(), fc.jsonValue()),
      editingInfo: fc.oneof(fc.record({ dataLastEditDate: fc.jsonValue() }), fc.jsonValue()),
    },
    { requiredKeys: [] },
  ),
);

describe('ArcGIS requests are unchanged', () => {
  // Feature: socrata-nys, Property 15: ArcGIS requests are unchanged
  // **Validates: Requirements 4.5, 5.7, 9.6, 20.7**
  it('every URL equals the 0.4.0 URL', () => {
    fc.assert(
      fc.property(
        specArb,
        text,
        fieldList,
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 0, max: 100000 }),
        fc.option(text, { nil: undefined }),
        (spec, where, fields, n, index, optWhere) => {
          expect(arcgis.candidateUrl(spec, where, fields, n)).toBe(
            ref.candidateUrl(spec.endpoint, where, fields, n),
          );
          expect(arcgis.groupedUrl(spec, fields, n)).toBe(ref.groupedUrl(spec.endpoint, fields));
          expect(arcgis.countUrl(spec, optWhere)).toBe(ref.countUrl(spec.endpoint, optWhere));
          expect(arcgis.addressAtUrl(spec, index, where)).toBe(
            ref.addressAtUrl(spec.endpoint, spec.addressField, index, where),
          );
          expect(arcgis.recordDateUrl(spec)).toBe(ref.recordDateUrl(spec.endpoint));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 15: ArcGIS requests are unchanged
  // **Validates: Requirements 4.5, 5.7, 9.6, 20.7**
  it('every reader gives the 0.4.0 outcome for any body', () => {
    fc.assert(
      fc.property(specArb, body, fieldList, fc.integer({ min: 1, max: 10 }), (spec, b, fields, limit) => {
        expect(arcgis.readCandidates(b, fields, limit)).toEqual(ref.readCandidates(b, limit));
        expect(arcgis.readGroups(b, fields)).toEqual(ref.readGroups(b));
        expect(arcgis.readCount(b)).toEqual(ref.readCount(b));
        expect(arcgis.readAddressAt(spec, b)).toEqual(ref.readAddressAt(spec.addressField, b));
        expect(arcgis.readRecordDate(b)).toEqual(ref.readRecordDate(b));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 15: ArcGIS requests are unchanged
  // **Validates: Requirements 4.5, 5.7, 9.6, 20.7**
  it('the candidate field list for a spec without zipField is the 0.4.0 list', async () => {
    await fc.assert(
      fc.asyncProperty(specArb, async (spec) => {
        let seen = '';
        const fetchStub = (async (url: string) => {
          seen = url;
          return new Response(JSON.stringify({ features: [] }), { status: 200 });
        }) as unknown as typeof fetch;
        await queryCandidates(spec, '1=1', { fetch: fetchStub });
        const outFields = new URL(seen).searchParams.get('outFields');
        expect(outFields).toBe(ref.candidateFields(spec).join(','));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
