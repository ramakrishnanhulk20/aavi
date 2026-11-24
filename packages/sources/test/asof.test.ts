// Does not cover the date conversion rules for all inputs (asof.property.test.ts) or a live layer.
// Replies come from recorded fixtures, with a date field added in memory, through the fake transport.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { asOfFromValue, layerEditAsOf } from '../src/asof.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec, lookup } from '../src/index.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';

function fixture(name: string): any {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

const woodwardGeocode = fixture('geocode-2-woodward.json');
const feedCandidates = fixture('feed-candidates-2-woodward.json');
const candidateGeocodes = [1, 2, 3].map((n) => fixture(`geocode-candidate-${n}-2-woodward.json`));
const typed: string = woodwardGeocode.result.input.address.address;

const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const FEED_HOST = new URL(detroitSpec.endpoint).host;
const DATE_FIELD = 'EDIT_DATE';
// 2024-03-05 at 23:30 in UTC. West of UTC this is still March 5, and east of it March 6.
const RECORD_MS = Date.UTC(2024, 2, 5, 23, 30);
const LAYER_MS = Date.UTC(2023, 10, 18, 0, 0);

const noneSpec: SourceSpec = { ...detroitSpec, asOf: { kind: 'none' } };
const rowSpec: SourceSpec = { ...detroitSpec, asOf: { kind: 'row-field', field: DATE_FIELD } };
const layerSpec: SourceSpec = { ...detroitSpec, asOf: { kind: 'layer-edit' } };

type LayerReply = Scripted | undefined;

function transport(opts: { layer?: LayerReply; rowDate?: unknown; feed?: unknown } = {}) {
  const replies = new Map<string, unknown>([[typed, woodwardGeocode]]);
  for (const reply of candidateGeocodes) replies.set(reply.result.input.address.address, reply);
  const rows = structuredClone(feedCandidates.features);
  for (const row of rows) row.attributes[DATE_FIELD] = opts.rowDate;
  const feed = opts.feed ?? { ...feedCandidates, features: rows };
  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const reply = replies.get(url.searchParams.get('address') ?? '');
      return reply === undefined ? undefined : { json: reply };
    }
    if (url.host === FEED_HOST) {
      if (url.pathname.endsWith('/query')) return { json: feed };
      return opts.layer;
    }
    return undefined;
  });
  const layerReads = () => fake.urls.filter((u) => !new URL(u).pathname.endsWith('/query') && u.startsWith(detroitSpec.endpoint));
  return { fake, layerReads };
}

const layerJson = (value: unknown): Scripted => ({ json: { editingInfo: { dataLastEditDate: value } } });

describe('asOf kind none', () => {
  it('gives date not published and makes no layer read', async () => {
    const { fake, layerReads } = transport();
    const result = await lookup(noneSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', asOf: 'date not published' });
    expect(layerReads()).toHaveLength(0);
  });
});

describe('asOf kind row-field', () => {
  it('gives the UTC day of the row value, with the record date basis', async () => {
    const { fake, layerReads } = transport({ rowDate: RECORD_MS });
    const result = await lookup(rowSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', asOf: { date: '2024-03-05', basis: 'record date' } });
    expect(layerReads()).toHaveLength(0);
  });

  it('asks for the date field in the one candidate query and makes no other call for it', async () => {
    const { fake } = transport({ rowDate: RECORD_MS });
    await lookup(rowSpec, typed, { fetch: fake.fetch });
    const feedUrls = fake.urls.filter((u) => u.startsWith(detroitSpec.endpoint));
    expect(feedUrls).toHaveLength(1);
    const fields = new URL(feedUrls[0]!).searchParams.get('outFields')!.split(',');
    expect(fields).toContain(DATE_FIELD);
  });

  it.each([
    ['null', null],
    ['text that is not a day', 'March 5, 2024'],
    ['a fraction', RECORD_MS + 0.5],
    ['out of range', 1],
  ])('gives date unavailable and keeps the class when the value is %s', async (_name, rowDate) => {
    const { fake } = transport({ rowDate });
    const result = await lookup(rowSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', class: 'unknown', asOf: 'date unavailable' });
    expect(JSON.stringify((result as any).asOf)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

describe('asOf kind layer-edit', () => {
  it('gives the UTC day the layer was last edited', async () => {
    const { fake } = transport({ layer: layerJson(LAYER_MS) });
    const result = await lookup(layerSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', asOf: { date: '2023-11-18', basis: 'layer last edited' } });
  });

  it('makes exactly one layer read per answer, at the endpoint with f=json', async () => {
    const { fake, layerReads } = transport({ layer: layerJson(LAYER_MS) });
    await lookup(layerSpec, typed, { fetch: fake.fetch });
    expect(layerReads()).toEqual([`${detroitSpec.endpoint}?f=json`]);
  });

  it.each([
    ['a failed read', { fault: 'server-error' } as Scripted],
    ['an oversize body', { fault: 'oversize-body' } as Scripted],
    ['a malformed body', { fault: 'malformed-json' } as Scripted],
    ['a malformed date', layerJson('yesterday')],
    ['a missing field', { json: { editingInfo: {} } } as Scripted],
    ['no editingInfo', { json: {} } as Scripted],
  ])('keeps the answer with date unavailable after %s', async (_name, layer) => {
    const { fake, layerReads } = transport({ layer });
    const result = await lookup(layerSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', class: 'unknown', asOf: 'date unavailable' });
    expect(JSON.stringify((result as any).asOf)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(layerReads()).toHaveLength(1);
  });

  it('keeps the answer with date unavailable after a timeout', async () => {
    vi.useFakeTimers();
    try {
      const { fake } = transport({ layer: { fault: 'timeout' } });
      const pending = lookup(layerSpec, typed, { fetch: fake.fetch });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toMatchObject({ state: 'answer', class: 'unknown', asOf: 'date unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['no candidate row', { ...feedCandidates, features: [] }],
    ['a cut-short candidate list', { ...feedCandidates, exceededTransferLimit: true }],
  ])('makes no layer read for a non-answer from %s', async (_name, feed) => {
    const { fake, layerReads } = transport({ layer: layerJson(LAYER_MS), feed });
    const result = await lookup(layerSpec, typed, { fetch: fake.fetch });
    expect(result).not.toHaveProperty('class');
    expect(result).not.toHaveProperty('asOf');
    expect(layerReads()).toHaveLength(0);
  });
});

describe('the clock', () => {
  const SENTINEL = new Date(Date.UTC(2031, 6, 7));
  const deps = (fetch: typeof globalThis.fetch) => ({ fetch, now: () => SENTINEL });

  it.each([
    ['none', noneSpec, {}],
    ['row-field with no value', rowSpec, { rowDate: null }],
    ['layer-edit with a failed read', layerSpec, { layer: { fault: 'server-error' } as Scripted }],
  ])('never puts deps.now into the result for %s', async (_name, spec, opts) => {
    const { fake } = transport(opts);
    const result = await lookup(spec, typed, deps(fake.fetch));
    expect(JSON.stringify(result)).not.toContain('2031');
  });
});

describe('record date text', () => {
  const UNAVAILABLE = 'date unavailable';

  it.each([
    ['an impossible day', '2026-02-30'],
    ['unpadded parts', '2026-1-5'],
    ['a leading space', ' 2026-11-10'],
    ['a time of day', '2026-11-10T00:00:00Z'],
    ['a day before the lower bound', '1999-12-31'],
    ['a day after the upper bound', '2100-01-02'],
    ['the empty string', ''],
  ])('gives date unavailable for %s', (_name, text) => {
    expect(asOfFromValue(text, 'record date')).toBe(UNAVAILABLE);
  });

  it.each(['2000-01-01', '2100-01-01'])('accepts the bound %s', (text) => {
    expect(asOfFromValue(text, 'record date')).toEqual({ date: text, basis: 'record date' });
  });

  it('gives the same text under a non-UTC time zone', () => {
    const saved = process.env.TZ;
    try {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = zone;
        expect(asOfFromValue('2000-01-01', 'record date')).toEqual({ date: '2000-01-01', basis: 'record date' });
        expect(asOfFromValue('2100-01-01', 'record date')).toEqual({ date: '2100-01-01', basis: 'record date' });
        expect(asOfFromValue('2026-11-10', 'record date')).toEqual({ date: '2026-11-10', basis: 'record date' });
        expect(asOfFromValue('2026-02-30', 'record date')).toBe(UNAVAILABLE);
      }
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });
});

describe('Socrata dataset date', () => {
  const nys = specFor('nys') as SourceSpec;
  const VIEW_URL = 'https://health.data.ny.gov/api/views/j63k-4n92.json';
  const UNAVAILABLE = 'date unavailable';
  const LOW_SECONDS = 946_684_800;
  const HIGH_SECONDS = 4_102_444_800;

  async function read(reply: Scripted) {
    const fake = createFakeFetch(() => reply);
    const asOf = await layerEditAsOf(nys, { fetch: fake.fetch });
    return { asOf, urls: fake.urls };
  }

  it('turns epoch seconds into the UTC day with the dataset last updated basis', async () => {
    const { asOf } = await read({ json: { rowsUpdatedAt: Math.floor(RECORD_MS / 1000) } });
    expect(asOf).toEqual({ date: '2024-03-05', basis: 'dataset last updated' });
  });

  it('accepts both bounds', async () => {
    expect((await read({ json: { rowsUpdatedAt: LOW_SECONDS } })).asOf).toEqual({
      date: '2000-01-01',
      basis: 'dataset last updated',
    });
    expect((await read({ json: { rowsUpdatedAt: HIGH_SECONDS } })).asOf).toEqual({
      date: '2100-01-01',
      basis: 'dataset last updated',
    });
  });

  it.each([
    ['milliseconds', RECORD_MS],
    ['text', '1700000000'],
    ['scientific text', '1.5e9'],
    ['a fraction', 1_700_000_000.5],
    ['null', null],
    ['below the lower bound', LOW_SECONDS - 1],
    ['above the upper bound', HIGH_SECONDS + 1],
    ['zero', 0],
  ])('gives date unavailable for %s', async (_name, rowsUpdatedAt) => {
    expect((await read({ json: { rowsUpdatedAt } })).asOf).toBe(UNAVAILABLE);
  });

  it('gives date unavailable for NaN, which JSON writes as null', async () => {
    expect((await read({ body: '{"rowsUpdatedAt": NaN}' })).asOf).toBe(UNAVAILABLE);
    expect((await read({ json: { rowsUpdatedAt: Number.NaN } })).asOf).toBe(UNAVAILABLE);
  });

  it('gives date unavailable when the field is missing or the body is not an object', async () => {
    expect((await read({ json: {} })).asOf).toBe(UNAVAILABLE);
    expect((await read({ json: [] })).asOf).toBe(UNAVAILABLE);
    expect((await read({ json: 'yesterday' })).asOf).toBe(UNAVAILABLE);
  });

  it.each([
    ['a server error', { fault: 'server-error' } as Scripted],
    ['an oversize body', { fault: 'oversize-body' } as Scripted],
    ['a malformed body', { fault: 'malformed-json' } as Scripted],
    ['a transport error', { fault: 'transport-error' } as Scripted],
  ])('gives date unavailable after %s', async (_name, reply) => {
    expect((await read(reply)).asOf).toBe(UNAVAILABLE);
  });

  it('gives date unavailable after a timeout', async () => {
    vi.useFakeTimers();
    try {
      const fake = createFakeFetch(() => ({ fault: 'timeout' }));
      const pending = layerEditAsOf(nys, { fetch: fake.fetch });
      await vi.advanceTimersByTimeAsync(130_000);
      expect(await pending).toBe(UNAVAILABLE);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks /api/views/<id>.json on the spec own host, once', async () => {
    const { urls } = await read({ json: { rowsUpdatedAt: LOW_SECONDS } });
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0]!);
    expect(url.host).toBe(new URL(nys.endpoint).host);
    expect(url.pathname).toBe('/api/views/j63k-4n92.json');
    expect(urls[0]).toBe(VIEW_URL);
  });

  it('keeps the ArcGIS basis layer last edited', async () => {
    const { fake } = transport({ layer: layerJson(LAYER_MS) });
    const result = await lookup(layerSpec, typed, { fetch: fake.fetch });
    expect(result).toMatchObject({ asOf: { date: '2023-11-18', basis: 'layer last edited' } });
  });
});

describe('CKAN dataset date', () => {
  const pittsburgh = specFor('pittsburgh') as SourceSpec;
  const UNAVAILABLE = 'date unavailable';

  async function read(reply: Scripted) {
    const fake = createFakeFetch(() => reply);
    const asOf = await layerEditAsOf(pittsburgh, { fetch: fake.fetch });
    return { asOf, urls: fake.urls };
  }
  const modified = (value: unknown): Scripted => ({ json: { success: true, result: { last_modified: value } } });

  it('keeps the day of the live form, with the dataset last updated basis', async () => {
    expect((await read(modified('2025-09-23T14:05:11.123456'))).asOf).toEqual({
      date: '2025-09-23',
      basis: 'dataset last updated',
    });
    expect((await read(modified('2025-09-23T14:05:11'))).asOf).toEqual({
      date: '2025-09-23',
      basis: 'dataset last updated',
    });
  });

  it('accepts both bounds', async () => {
    expect((await read(modified('2000-01-01T00:00:00'))).asOf).toEqual({ date: '2000-01-01', basis: 'dataset last updated' });
    expect((await read(modified('2100-01-01T00:00:00'))).asOf).toEqual({ date: '2100-01-01', basis: 'dataset last updated' });
  });

  it.each([
    ['a Z suffix', '2025-09-23T14:05:11Z'],
    ['an offset suffix', '2025-09-23T14:05:11+00:00'],
    ['an impossible day', '2026-02-30T00:00:00'],
    ['a day before the lower bound', '1999-12-31T00:00:00'],
    ['a day after the upper bound', '2100-01-02T00:00:00'],
    ['a day with no time', '2025-09-23'],
    ['a trailing newline', '2025-09-23T14:05:11\n'],
    ['a number', 1_758_636_311_000],
    ['null', null],
  ])('gives date unavailable for %s', async (_name, value) => {
    expect((await read(modified(value))).asOf).toBe(UNAVAILABLE);
  });

  it.each([
    ['a server error', { fault: 'server-error' } as Scripted],
    ['an oversize body', { fault: 'oversize-body' } as Scripted],
    ['a malformed body', { fault: 'malformed-json' } as Scripted],
    ['success not true', { json: { success: false, result: { last_modified: '2025-09-23T00:00:00' } } } as Scripted],
    ['no result', { json: { success: true } } as Scripted],
  ])('gives date unavailable after %s', async (_name, reply) => {
    expect((await read(reply)).asOf).toBe(UNAVAILABLE);
  });

  it('gives date unavailable after a timeout', async () => {
    vi.useFakeTimers();
    try {
      const fake = createFakeFetch(() => ({ fault: 'timeout' }));
      const pending = layerEditAsOf(pittsburgh, { fetch: fake.fetch });
      await vi.advanceTimersByTimeAsync(130_000);
      expect(await pending).toBe(UNAVAILABLE);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks resource_show with the resource id on the spec own host, once', async () => {
    const { urls } = await read(modified('2025-09-23T00:00:00'));
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0]!);
    expect(url.host).toBe(new URL(pittsburgh.endpoint).host);
    expect(url.pathname).toBe('/api/3/action/resource_show');
    expect(url.searchParams.get('id')).toBe(pittsburgh.resource);
  });

  it('keeps the ArcGIS and Socrata bases', async () => {
    const nys = specFor('nys') as SourceSpec;
    const fake = createFakeFetch(() => ({ json: { rowsUpdatedAt: 1_700_000_000 } }));
    expect(await layerEditAsOf(nys, { fetch: fake.fetch })).toEqual({ date: '2023-11-14', basis: 'dataset last updated' });
    expect(layerSpec.dialect).toBe('arcgis');
  });
});
