// Covers the request text and reply reading of queryFieldList for each dialect, against scripted metadata replies.
// Does not cover the schema check that uses the list, the gate command, or any live city server.
import { describe, expect, it } from 'vitest';
import { MAX_FIELD_COUNT, queryFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

const detroit = specOf('detroit');
const nys = specOf('nys');
const pittsburgh = specOf('pittsburgh');

const LEAD_URL =
  'https://data.wprdc.org/api/3/action/datastore_search?resource_id=2ddfd798-b71a-4f78-bc17-8c54c6a30511&limit=0';
const ADDRESS_URL =
  'https://data.wprdc.org/api/3/action/datastore_search?resource_id=65855e14-549e-4992-b5be-d629afc676fa&limit=0';

const arcgisReply = (fields: unknown) => ({ json: { fields } });
const socrataReply = (columns: unknown) => ({ json: { columns } });
const ckanReply = (fields: unknown) => ({ json: { success: true, result: { fields } } });

const many = (n: number, make: (i: number) => unknown): unknown[] => Array.from({ length: n }, (_, i) => make(i));

describe('the exact request and the name and type translation', () => {
  it('arcgis asks the layer for its own description and keeps name and type', async () => {
    const fake = createFakeFetch(() =>
      arcgisReply([
        { name: 'Status', type: 'esriFieldTypeString', alias: 'ignored' },
        { name: 'OBJECTID', type: 'esriFieldTypeOID' },
      ]),
    );
    const out = await queryFieldList(detroit, { fetch: fake.fetch });
    expect(fake.urls).toEqual([`${detroit.endpoint}?f=json`]);
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        { name: 'OBJECTID', type: 'esriFieldTypeOID' },
        { name: 'Status', type: 'esriFieldTypeString' },
      ],
    });
  });

  it('socrata asks the dataset view on its own host and reads fieldName and dataTypeName', async () => {
    const fake = createFakeFetch(() =>
      socrataReply([
        { fieldName: 'pws_name', dataTypeName: 'text', name: 'ignored' },
        { fieldName: 'lead_status', dataTypeName: 'text' },
        { fieldName: 'count', dataTypeName: 'number' },
      ]),
    );
    const out = await queryFieldList(nys, { fetch: fake.fetch });
    expect(fake.urls).toEqual(['https://health.data.ny.gov/api/views/j63k-4n92.json']);
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        { name: 'count', type: 'number' },
        { name: 'lead_status', type: 'text' },
        { name: 'pws_name', type: 'text' },
      ],
    });
  });

  it('ckan with no addressTable makes one read with limit 0 and no prefix', async () => {
    const spec: SourceSpec = { ...pittsburgh };
    delete spec.addressTable;
    const fake = createFakeFetch(() => ckanReply([{ id: 'public_status', type: 'text' }]));
    const out = await queryFieldList(spec, { fetch: fake.fetch });
    expect(fake.urls).toEqual([LEAD_URL]);
    expect(out).toEqual({ kind: 'fields', fields: [{ name: 'public_status', type: 'text' }] });
  });

  it('ckan with an addressTable reads the lead table, then the address table, and merges with l. and a.', async () => {
    const fake = createFakeFetch((url) =>
      url.searchParams.get('resource_id') === '2ddfd798-b71a-4f78-bc17-8c54c6a30511'
        ? ckanReply([
            { id: 'public_status', type: 'text' },
            { id: '_id', type: 'int' },
          ])
        : ckanReply([
            { id: 'PARID', type: 'text' },
            { id: '_id', type: 'int' },
          ]),
    );
    const out = await queryFieldList(pittsburgh, { fetch: fake.fetch });
    expect(fake.urls).toEqual([LEAD_URL, ADDRESS_URL]);
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        { name: 'a.PARID', type: 'text' },
        { name: 'a._id', type: 'int' },
        { name: 'l._id', type: 'int' },
        { name: 'l.public_status', type: 'text' },
      ],
    });
  });
});

const BAD_SHAPE = { kind: 'failed', reason: 'bad-shape' };

describe('a reply of the wrong shape gives bad-shape and no list', () => {
  it.each([
    ['arcgis', detroit, { json: { name: 'layer' } }],
    ['arcgis error object', detroit, { json: { error: { code: 400 } } }],
    ['socrata', nys, { json: { name: 'view' } }],
    ['ckan', pittsburgh, { json: { success: true, result: {} } }],
    ['ckan unsuccessful', pittsburgh, { json: { success: false, result: { fields: [] } } }],
  ] as const)('%s reply missing its field list', async (_name, spec, reply) => {
    const fake = createFakeFetch(() => reply);
    expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
  });

  it.each([
    ['arcgis', detroit, arcgisReply],
    ['socrata', nys, socrataReply],
    ['ckan', pittsburgh, ckanReply],
  ] as const)('%s list that is not an array', async (_name, spec, reply) => {
    for (const notAList of [{ 0: {} }, 'text', 7, null]) {
      const fake = createFakeFetch(() => reply(notAList));
      expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
    }
  });

  const odd: Array<[string, SourceSpec, (entries: unknown) => { json: unknown }, unknown[]]> = [
    ['arcgis', detroit, arcgisReply, [{ name: 'A', type: 't' }, { type: 't' }]],
    ['socrata', nys, socrataReply, [{ fieldName: 'a', dataTypeName: 't' }, { dataTypeName: 't' }]],
    ['ckan', pittsburgh, ckanReply, [{ id: 'a', type: 't' }, { type: 't' }]],
  ];
  it.each(odd)('%s entry with no name', async (_name, spec, reply, entries) => {
    const fake = createFakeFetch(() => reply(entries));
    expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
  });

  const nonText: Array<[string, SourceSpec, (entries: unknown) => { json: unknown }, unknown[]]> = [
    ['arcgis', detroit, arcgisReply, [{ name: 'A', type: 7 }]],
    ['socrata', nys, socrataReply, [{ fieldName: 'a', dataTypeName: null }]],
    ['ckan', pittsburgh, ckanReply, [{ id: 'a', type: ['text'] }]],
  ];
  it.each(nonText)('%s entry with a non-text type', async (_name, spec, reply, entries) => {
    const fake = createFakeFetch(() => reply(entries));
    expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
  });

  it.each([
    ['arcgis', detroit, arcgisReply, (i: number) => ({ name: `f${i}`, type: 't' })],
    ['socrata', nys, socrataReply, (i: number) => ({ fieldName: `f${i}`, dataTypeName: 't' })],
    ['ckan', pittsburgh, ckanReply, (i: number) => ({ id: `f${i}`, type: 't' })],
  ] as const)('%s reply over the size cap', async (_name, spec, reply, make) => {
    const over = createFakeFetch(() => reply(many(MAX_FIELD_COUNT + 1, make)));
    expect(await queryFieldList(spec, { fetch: over.fetch })).toEqual(BAD_SHAPE);
  });

  it('accepts a list exactly at the cap', async () => {
    const fake = createFakeFetch(() => arcgisReply(many(MAX_FIELD_COUNT, (i) => ({ name: `f${i}`, type: 't' }))));
    const out = await queryFieldList(detroit, { fetch: fake.fetch });
    expect(out.kind === 'fields' && out.fields.length).toBe(MAX_FIELD_COUNT);
  });

  it.each([
    ['arcgis', detroit, arcgisReply, [{ name: 'A', type: 't' }, { name: 'A', type: 'u' }]],
    ['socrata', nys, socrataReply, [{ fieldName: 'a', dataTypeName: 't' }, { fieldName: 'a', dataTypeName: 'u' }]],
    ['ckan', pittsburgh, ckanReply, [{ id: 'a', type: 't' }, { id: 'a', type: 'u' }]],
  ] as const)('%s duplicate name', async (_name, spec, reply, entries) => {
    const fake = createFakeFetch(() => reply(entries));
    expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
  });

  it('ckan: the same column name in both tables is not a duplicate, because of the prefixes', async () => {
    const fake = createFakeFetch(() => ckanReply([{ id: 'x', type: 't' }]));
    const out = await queryFieldList(pittsburgh, { fetch: fake.fetch });
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        { name: 'a.x', type: 't' },
        { name: 'l.x', type: 't' },
      ],
    });
  });
});

describe('failures of the read itself', () => {
  it('gives no partial list when the second ckan read fails', async () => {
    const fake = createFakeFetch((_url, call) =>
      call === 0 ? ckanReply([{ id: 'public_status', type: 'text' }]) : { fault: 'server-error' },
    );
    const out = await queryFieldList(pittsburgh, { fetch: fake.fetch });
    expect(out).toEqual({ kind: 'failed', reason: 'http-status' });
    expect(fake.urls).toEqual([LEAD_URL, ADDRESS_URL]);
  });

  it('gives no partial list when the first ckan read fails, and does not ask for the second', async () => {
    const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
    const out = await queryFieldList(pittsburgh, { fetch: fake.fetch });
    expect(out).toEqual({ kind: 'failed', reason: 'network' });
    expect(fake.urls).toEqual([LEAD_URL]);
  });

  it('gives bad-shape when the second ckan reply is unreadable', async () => {
    const fake = createFakeFetch((_url, call) =>
      call === 0 ? ckanReply([{ id: 'a', type: 't' }]) : { json: { success: true, result: {} } },
    );
    expect(await queryFieldList(pittsburgh, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
  });

  it.each([
    ['transport-error', 'network'],
    ['server-error', 'http-status'],
    ['malformed-json', 'bad-json'],
    ['certificate-error', 'tls'],
  ] as const)('passes a %s through as %s for every dialect', async (fault, reason) => {
    for (const spec of [detroit, nys, pittsburgh]) {
      const fake = createFakeFetch(() => ({ fault }));
      expect(await queryFieldList(spec, { fetch: fake.fetch })).toEqual({ kind: 'failed', reason });
    }
  });
});

describe('what the requests carry', () => {
  it('sends the app token to the spec own host and to nobody else', async () => {
    const fake = createFakeFetch(() => socrataReply([{ fieldName: 'a', dataTypeName: 't' }]));
    await queryFieldList(nys, { fetch: fake.fetch, appToken: 'token-123' });
    expect(fake.urls.map((u) => new URL(u).host)).toEqual([new URL(nys.endpoint).host]);
    expect(fake.requestHeaders[0]?.['x-app-token']).toBe('token-123');
  });

  it('sends no token when none is set, or when the dialect is not socrata', async () => {
    const plain = createFakeFetch(() => socrataReply([]));
    await queryFieldList(nys, { fetch: plain.fetch });
    expect(plain.requestHeaders[0]?.['x-app-token']).toBeUndefined();

    const arc = createFakeFetch(() => arcgisReply([]));
    await queryFieldList(detroit, { fetch: arc.fetch, appToken: 'token-123' });
    const ckan = createFakeFetch(() => ckanReply([]));
    await queryFieldList(pittsburgh, { fetch: ckan.fetch, appToken: 'token-123' });
    for (const header of [...arc.requestHeaders, ...ckan.requestHeaders]) {
      expect(header['x-app-token']).toBeUndefined();
    }
  });

  it('holds no address, row id or filter in any request, and every request stays on the spec host', async () => {
    const cases: Array<[SourceSpec, () => { json: unknown }]> = [
      [detroit, () => arcgisReply([])],
      [nys, () => socrataReply([])],
      [pittsburgh, () => ckanReply([])],
    ];
    for (const [spec, reply] of cases) {
      const fake = createFakeFetch(reply);
      await queryFieldList(spec, { fetch: fake.fetch, appToken: 'token-123' });
      for (const raw of fake.urls) {
        const url = new URL(raw);
        expect(url.host).toBe(new URL(spec.endpoint).host);
        for (const name of ['where', 'q', 'sql', 'objectIds', '$where', '$select']) {
          expect(url.searchParams.has(name)).toBe(false);
        }
        expect(raw).not.toMatch(/row-|__rowId|:id|grant/i);
        if (spec.dialect === 'ckan') expect(url.searchParams.get('limit')).toBe('0');
      }
    }
  });
});

describe('coded values keep their code and their label', () => {
  const coded = (codedValues: unknown) =>
    arcgisReply([{ name: 'Status', type: 'esriFieldTypeInteger', domain: { type: 'codedValue', name: 'd', codedValues } }]);

  it('arcgis returns each coded value as a code and label pair, sorted by code', async () => {
    const fake = createFakeFetch(() =>
      coded([
        { name: 'Lead', code: 1 },
        { name: 'Unknown', code: 0 },
        { name: 'Non-Lead', code: '2' },
      ]),
    );
    const out = await queryFieldList(detroit, { fetch: fake.fetch });
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        {
          name: 'Status',
          type: 'esriFieldTypeInteger',
          codes: [
            { code: '0', label: 'Unknown' },
            { code: '1', label: 'Lead' },
            { code: '2', label: 'Non-Lead' },
          ],
        },
      ],
    });
  });

  it('arcgis gives an empty label to a coded value that publishes none', async () => {
    const fake = createFakeFetch(() => coded([{ code: 'B' }, { name: 7, code: 'A' }, { name: 'Named', code: 'C' }]));
    const out = await queryFieldList(detroit, { fetch: fake.fetch });
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        {
          name: 'Status',
          type: 'esriFieldTypeInteger',
          codes: [
            { code: 'A', label: '' },
            { code: 'B', label: '' },
            { code: 'C', label: 'Named' },
          ],
        },
      ],
    });
  });
});
