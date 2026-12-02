// Does not cover the where clause, generated specs or CKAN reply parsing. The property files
// and the dialect tests do. Network faults are scripted, not recorded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_GROUPS,
  groupCap,
  queryAddressAt,
  queryCandidates,
  queryCount,
  queryGroupedCounts,
  queryLayerEditDate,
  queryPartGroups,
  querySampleSpace,
  timeoutFor,
} from '../src/feed.js';
import { TIMEOUT_MS } from '../src/net.js';
import { detroitSpec, specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { buildSampleWhere } from '../src/where.js';

afterEach(() => {
  vi.useRealTimers();
});

const WHOLE = 'FEDERALCLASSIFICATION';
const UTILITY = 'PUBLICMATERIAL';
const HOME = 'PRIVATEMATERIAL';

const { utilitySide: _u, homeSide: _h, ...withoutSides } = detroitSpec;
const noSideSpec: SourceSpec = withoutSides;

function feature(n: number): { attributes: Record<string, unknown> } {
  return { attributes: { OBJECTID: n, [detroitSpec.addressField]: `${n} TEST ST`, [WHOLE]: 'Lead Status Unknown' } };
}

function groupFeature(n: number): { attributes: Record<string, unknown> } {
  return { attributes: { [WHOLE]: `class ${n}`, n: 1 } };
}

function paramsOf(url: string | undefined): URLSearchParams {
  return new URL(url as string).searchParams;
}

describe('queryCandidates outFields for Detroit', () => {
  it('sends the address field and the three declared fields, and nothing else', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(paramsOf(fake.urls[0]).get('outFields')).toBe(
      'PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL,OBJECTID',
    );
  });
});

describe('queryGroupedCounts', () => {
  it('sends one request grouped by the whole-line field with no resultRecordCount', async () => {
    const fake = createFakeFetch(() => ({
      json: { features: [{ attributes: { [WHOLE]: 'Lead', n: 4 } }] },
    }));
    const outcome = await queryGroupedCounts(detroitSpec, { fetch: fake.fetch });

    expect(fake.urls).toHaveLength(1);
    const params = paramsOf(fake.urls[0]);
    expect(params.get('groupByFieldsForStatistics')).toBe(WHOLE);
    expect(params.has('resultRecordCount')).toBe(false);
    expect(JSON.parse(params.get('outStatistics') as string)).toEqual([
      { statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' },
    ]);
    expect(outcome).toEqual({ kind: 'groups', groups: [{ value: 'Lead', n: 4 }] });
  });

  it('gives truncated when exceededTransferLimit is true', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [], exceededTransferLimit: true } }));
    expect(await queryGroupedCounts(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'truncated' });
  });

  it('gives truncated for 1001 groups', async () => {
    const features = Array.from({ length: MAX_GROUPS + 1 }, (_, i) => groupFeature(i));
    const fake = createFakeFetch(() => ({ json: { features } }));
    expect(await queryGroupedCounts(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'truncated' });
  });

  it('gives groups for exactly 1000 groups', async () => {
    const features = Array.from({ length: MAX_GROUPS }, (_, i) => groupFeature(i));
    const fake = createFakeFetch(() => ({ json: { features } }));
    const outcome = await queryGroupedCounts(detroitSpec, { fetch: fake.fetch });
    expect(outcome.kind).toBe('groups');
  });

  it('gives error for an error object sent with HTTP 200', async () => {
    const fake = createFakeFetch(() => ({ json: { error: { code: 400, message: 'Invalid query' } } }));
    expect(await queryGroupedCounts(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'error' });
  });
});

describe('queryPartGroups', () => {
  it('sends one request grouped by every declared field with no resultRecordCount', async () => {
    const fake = createFakeFetch(() => ({
      json: { features: [{ attributes: { [WHOLE]: 'Lead', [UTILITY]: 'PB', [HOME]: 'COP', n: 4 } }] },
    }));
    const outcome = await queryPartGroups(detroitSpec, { fetch: fake.fetch });

    expect(fake.urls).toHaveLength(1);
    const params = paramsOf(fake.urls[0]);
    expect(params.get('groupByFieldsForStatistics')).toBe([WHOLE, UTILITY, HOME].join(','));
    expect(params.has('resultRecordCount')).toBe(false);
    expect(outcome).toEqual({
      kind: 'groups',
      groups: [{ values: { [WHOLE]: 'Lead', [UTILITY]: 'PB', [HOME]: 'COP' }, n: 4 }],
    });
  });

  it('gives truncated when exceededTransferLimit is true', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [], exceededTransferLimit: true } }));
    expect(await queryPartGroups(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'truncated' });
  });

  it('gives truncated for 1001 groups and groups for 1000', async () => {
    const over = Array.from({ length: MAX_GROUPS + 1 }, (_, i) => groupFeature(i));
    const fakeOver = createFakeFetch(() => ({ json: { features: over } }));
    expect(await queryPartGroups(detroitSpec, { fetch: fakeOver.fetch })).toEqual({ kind: 'truncated' });

    const at = over.slice(0, MAX_GROUPS);
    const fakeAt = createFakeFetch(() => ({ json: { features: at } }));
    expect((await queryPartGroups(detroitSpec, { fetch: fakeAt.fetch })).kind).toBe('groups');
  });

  it('gives error for an error object sent with HTTP 200', async () => {
    const fake = createFakeFetch(() => ({ json: { error: { code: 400, message: 'Invalid query' } } }));
    expect(await queryPartGroups(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'error' });
  });

  it.each([
    ['an array', []],
    ['a number', 7],
    ['features that is not a list', { features: 'none' }],
    ['a feature without attributes', { features: [{}] }],
  ])('gives failed with bad-shape for %s', async (_name, json) => {
    const fake = createFakeFetch(() => ({ json }));
    expect(await queryPartGroups(detroitSpec, { fetch: fake.fetch })).toEqual({
      kind: 'failed',
      reason: 'bad-shape',
    });
  });

  it('gives a named non-answer for a timeout', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const pending = queryPartGroups(detroitSpec, { fetch: fake.fetch });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await pending).toEqual({ kind: 'failed', reason: 'timeout' });
  });

  it('gives a named non-answer when the size cap is hit', async () => {
    const fake = createFakeFetch(() => ({ fault: 'oversize-body' }));
    expect(await queryPartGroups(detroitSpec, { fetch: fake.fetch })).toEqual({
      kind: 'failed',
      reason: 'too-large',
    });
  });

  it('gives a named non-answer for a redirect to another host', async () => {
    const fake = createFakeFetch(() => ({ redirectTo: 'https://other.example.net/x' }));
    expect(await queryPartGroups(detroitSpec, { fetch: fake.fetch })).toEqual({
      kind: 'failed',
      reason: 'redirect-host',
    });
    expect(fake.calls()).toBe(1);
  });
});

describe('queryLayerEditDate', () => {
  it('reads the layer description at the endpoint with f=json only', async () => {
    const fake = createFakeFetch(() => ({ json: { editingInfo: { dataLastEditDate: 1700000000000 } } }));
    const outcome = await queryLayerEditDate(detroitSpec, { fetch: fake.fetch });
    expect(fake.urls).toEqual([`${detroitSpec.endpoint}?f=json`]);
    expect(outcome).toEqual({ kind: 'value', value: 1700000000000 });
  });

  it('gives an undefined value when editingInfo is missing', async () => {
    const fake = createFakeFetch(() => ({ json: { name: 'layer' } }));
    expect(await queryLayerEditDate(detroitSpec, { fetch: fake.fetch })).toEqual({
      kind: 'value',
      value: undefined,
    });
  });
});

describe('queryCandidates faults and limits', () => {
  const faults: [string, Scripted | (() => Scripted), string][] = [
    ['size cap hit', { fault: 'oversize-body' }, 'too-large'],
    ['redirect to another host', { redirectTo: 'https://other.example.net/x' }, 'redirect-host'],
  ];

  it.each(faults)('gives a named non-answer with no class on %s', async (_name, scripted, reason) => {
    const fake = createFakeFetch(() => (typeof scripted === 'function' ? scripted() : scripted));
    const outcome = await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(outcome).toEqual({ kind: 'failed', reason });
    expect(outcome).not.toHaveProperty('class');
    expect(outcome).not.toHaveProperty('rows');
  });

  it('gives a named non-answer with no class on a timeout', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const pending = queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'failed', reason: 'timeout' });
    expect(outcome).not.toHaveProperty('rows');
  });

  it('asks for at most 6 rows', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(paramsOf(fake.urls[0]).get('resultRecordCount')).toBe('6');
  });

  it('gives rows for 5 candidates', async () => {
    const features = [1, 2, 3, 4, 5].map(feature);
    const fake = createFakeFetch(() => ({ json: { features } }));
    const outcome = await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(outcome.kind).toBe('rows');
  });

  it('gives incomplete, with no rows, when the row limit of 6 is reached', async () => {
    const features = [1, 2, 3, 4, 5, 6].map(feature);
    const fake = createFakeFetch(() => ({ json: { features } }));
    const outcome = await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(outcome).toEqual({ kind: 'incomplete' });
  });

  it('gives incomplete when the server sets exceededTransferLimit', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [feature(1)], exceededTransferLimit: true } }));
    expect(await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch })).toEqual({ kind: 'incomplete' });
  });
});

describe('queryCandidates outFields for a spec with no side', () => {
  it('sends only the address field and the whole-line field', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await queryCandidates(noSideSpec, '1=1', { fetch: fake.fetch });
    expect(paramsOf(fake.urls[0]).get('outFields')).toBe(`${detroitSpec.addressField},${WHOLE},OBJECTID`);
  });
});

describe('feed.ts network entry point', () => {
  it('has exactly one guardedJson( call, inside readJson', () => {
    const source = readFileSync(join(PACKAGE_FOLDER, 'src', 'feed.ts'), 'utf8');
    const calls = source.split('guardedJson(').length - 1;
    expect(calls).toBe(1);

    const start = source.indexOf('function readJson(');
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('\n}', start);
    expect(source.slice(start, end)).toContain('guardedJson(');
  });
});

const nysSpec = specFor('nys') as SourceSpec;

function socrataGroupRows(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => ({ sl_category: `class ${i}`, n: '1' }));
}

describe('groupCap', () => {
  it('is 1000 for arcgis and 5000 for socrata', () => {
    expect(groupCap(detroitSpec)).toBe(1000);
    expect(groupCap(nysSpec)).toBe(5000);
  });
});

describe('timeoutFor', () => {
  const base = { ...detroitSpec, timeoutMs: undefined, groupTimeoutMs: undefined } as SourceSpec;
  const kinds = ['candidates', 'group', 'count', 'address', 'record-date'] as const;

  it.each(kinds)('uses the shared default for %s when the spec sets nothing', (kind) => {
    expect(timeoutFor(base, kind)).toBe(TIMEOUT_MS);
  });

  it.each(kinds)('uses timeoutMs for %s, and groupTimeoutMs only for group', (kind) => {
    const spec = { ...base, timeoutMs: 20000, groupTimeoutMs: 90000 } as SourceSpec;
    expect(timeoutFor(spec, kind)).toBe(kind === 'group' ? 90000 : 20000);
  });

  it('uses timeoutMs for group when groupTimeoutMs is not set', () => {
    expect(timeoutFor({ ...base, timeoutMs: 20000 } as SourceSpec, 'group')).toBe(20000);
  });

  it('ignores groupTimeoutMs outside group', () => {
    expect(timeoutFor({ ...base, groupTimeoutMs: 90000 } as SourceSpec, 'count')).toBe(TIMEOUT_MS);
  });
});

describe('queryCount for a Socrata spec', () => {
  async function countOf(json: unknown) {
    const fake = createFakeFetch(() => ({ json }));
    return queryCount(nysSpec, undefined, { fetch: fake.fetch });
  }

  it.each(['0', '5863097'])('accepts the text count %j', async (text) => {
    expect(await countOf([{ n: text }])).toEqual({ kind: 'count', count: Number(text) });
  });

  it.each(['', '-1', '01', '1.0', '1e3', ' 5', '9007199254740993'])('gives bad-count for %j', async (text) => {
    expect(await countOf([{ n: text }])).toEqual({ kind: 'bad-count' });
  });

  it('gives bad-count for a JSON number', async () => {
    expect(await countOf([{ n: 5 }])).toEqual({ kind: 'bad-count' });
  });

  it.each([
    ['no n', [{}]],
    ['two rows', [{ n: '1' }, { n: '2' }]],
    ['a non-array', { n: '1' }],
  ])('gives a named failure for a reply with %s', async (_name, json) => {
    expect(await countOf(json)).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });
});

describe('grouped reads for a Socrata spec', () => {
  it('gives truncated for an ArcGIS group count of 1,001', async () => {
    const features = Array.from({ length: 1001 }, (_, i) => groupFeature(i));
    const fake = createFakeFetch(() => ({ json: { features } }));
    expect(await queryGroupedCounts(detroitSpec, { fetch: fake.fetch })).toEqual({ kind: 'truncated' });
  });

  it('gives truncated for a Socrata group count of 5,001', async () => {
    const fake = createFakeFetch(() => ({ json: socrataGroupRows(5001) }));
    expect(await queryGroupedCounts(nysSpec, { fetch: fake.fetch })).toEqual({ kind: 'truncated' });
  });

  it('gives groups for a Socrata group count of 1,150', async () => {
    const fake = createFakeFetch(() => ({ json: socrataGroupRows(1150) }));
    const outcome = await queryGroupedCounts(nysSpec, { fetch: fake.fetch });
    expect(outcome.kind).toBe('groups');
    if (outcome.kind === 'groups') expect(outcome.groups).toHaveLength(1150);
  });

  it('carries null for a group row with no sl_category', async () => {
    const fake = createFakeFetch(() => ({ json: [{ n: '7' }] }));
    expect(await queryGroupedCounts(nysSpec, { fetch: fake.fetch })).toEqual({
      kind: 'groups',
      groups: [{ value: null, n: 7 }],
    });
  });

  it('sends $limit on every grouped request', async () => {
    const fake = createFakeFetch(() => ({ json: [] }));
    await queryGroupedCounts(nysSpec, { fetch: fake.fetch });
    await queryPartGroups(nysSpec, { fetch: fake.fetch });
    expect(fake.urls).toHaveLength(2);
    for (const url of fake.urls) expect(paramsOf(url).get('$limit')).toBe('5001');
  });
});

describe('queryAddressAt for nys', () => {
  it('step one selects only :id, ordered by :id, with the offset and a limit of 1', async () => {
    const fake = createFakeFetch(() => ({ json: [] }));
    await queryAddressAt(nysSpec, 42, { fetch: fake.fetch });
    expect(fake.urls).toHaveLength(1);
    expect(Object.fromEntries(paramsOf(fake.urls[0]))).toEqual({
      $select: ':id',
      $order: ':id',
      $offset: '42',
      $limit: '1',
    });
  });

  it('step one carries the spec filter when it is not match-all', async () => {
    const filtered = { ...nysSpec, exclude: { field: 'sl_category', value: 'Lead' } } as SourceSpec;
    const fake = createFakeFetch(() => ({ json: [] }));
    await queryAddressAt(filtered, 3, { fetch: fake.fetch });
    expect(Object.fromEntries(paramsOf(fake.urls[0]))).toEqual({
      $select: ':id',
      $where: buildSampleWhere(filtered),
      $order: ':id',
      $offset: '3',
      $limit: '1',
    });
  });

  it('step two selects the address and ZIP fields for the quoted id with a limit of 1', async () => {
    const id = 'row-ab12.cd34_ef56';
    const fake = createFakeFetch((url) => ({
      json: url.searchParams.get('$select') === ':id' ? [{ ':id': id }] : [{ street_address: 'x', zip_code: '10001' }],
    }));
    const out = await queryAddressAt(nysSpec, 7, { fetch: fake.fetch });
    expect(out).toEqual({ kind: 'address', address: 'x', zip: '10001' });
    expect(fake.urls).toHaveLength(2);
    expect(Object.fromEntries(paramsOf(fake.urls[1]))).toEqual({
      $select: 'street_address,zip_code',
      $where: ":id = 'row-ab12.cd34_ef56'",
      $limit: '1',
    });
  });

  it('a refused id makes no second request', async () => {
    const fake = createFakeFetch(() => ({ json: [{ ':id': "row-ab12.cd34_ef56' --" }] }));
    expect(await queryAddressAt(nysSpec, 0, { fetch: fake.fetch })).toEqual({ kind: 'unresolved' });
    expect(fake.urls).toHaveLength(1);
  });

  it('a step-two reply with no row is unresolved, and a transport fault keeps its name', async () => {
    const empty = createFakeFetch((url) => ({
      json: url.searchParams.get('$select') === ':id' ? [{ ':id': 'row-ab12.cd34_ef56' }] : [],
    }));
    expect(await queryAddressAt(nysSpec, 0, { fetch: empty.fetch })).toEqual({ kind: 'unresolved' });
    const down = createFakeFetch((url) =>
      url.searchParams.get('$select') === ':id' ? { json: [{ ':id': 'row-ab12.cd34_ef56' }] } : { fault: 'transport-error' },
    );
    const out = await queryAddressAt(nysSpec, 0, { fetch: down.fetch });
    expect(out.kind).toBe('failed');
  });
});

const pittsburghSpec = specFor('pittsburgh') as SourceSpec;

function ckanOk(records: Record<string, unknown>[]): Scripted {
  return { json: { success: true, result: { fields: [], records } } };
}

function sqlOfUrl(url: string | undefined): string {
  return paramsOf(url).get('sql') as string;
}

describe('groupCap for ckan', () => {
  it('is 5000 for ckan and socrata, and 1000 for arcgis', () => {
    expect(groupCap(pittsburghSpec)).toBe(5000);
    expect(groupCap(nysSpec)).toBe(5000);
    expect(groupCap(detroitSpec)).toBe(1000);
  });
});

describe('timeoutFor for ckan', () => {
  const base = { ...pittsburghSpec, timeoutMs: undefined, groupTimeoutMs: undefined } as SourceSpec;
  const kinds = ['candidates', 'group', 'count', 'address', 'record-date', 'range'] as const;

  it.each(kinds)('uses the shared default for %s when the spec sets nothing', (kind) => {
    expect(timeoutFor(base, kind)).toBe(TIMEOUT_MS);
  });

  it.each(kinds)('uses timeoutMs for %s and groupTimeoutMs only for group', (kind) => {
    const spec = { ...base, timeoutMs: 20000, groupTimeoutMs: 90000 } as SourceSpec;
    expect(timeoutFor(spec, kind)).toBe(kind === 'group' ? 90000 : 20000);
  });

  it('gives Pittsburgh 30000 for the grouped request', () => {
    expect(timeoutFor(pittsburghSpec, 'group')).toBe(30000);
  });

  it('waits 30000 ms for Pittsburgh grouped counts before the timeout', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const pending = queryPartGroups(pittsburghSpec, { fetch: fake.fetch });
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(29999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ kind: 'failed', reason: 'timeout' });
  });
});

describe('candidate fields', () => {
  it('ends the Pittsburgh select list with the house number, fraction and unit columns and then the row id', async () => {
    const fake = createFakeFetch(() => ckanOk([]));
    await queryCandidates(pittsburghSpec, '1=1', { fetch: fake.fetch });
    const list = /^SELECT (.+?) FROM /.exec(sqlOfUrl(fake.urls[0]))?.[1] as string;
    const tail = [pittsburghSpec.houseNumberField, pittsburghSpec.fractionField, pittsburghSpec.unitField]
      .map((field) => `a."${field}", `)
      .join('');
    expect(list.endsWith(`${tail}l."_id" AS _id`)).toBe(true);
  });

  it('sends the Detroit outFields with the row id last', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await queryCandidates(detroitSpec, '1=1', { fetch: fake.fetch });
    expect(paramsOf(fake.urls[0]).get('outFields')).toBe(
      'PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL,OBJECTID',
    );
  });
});

describe('queryAddressAt for a ckan spec', () => {
  const space = { size: 10, first: 100 };

  it.each([
    ['below the range', -1, space],
    ['above the range', 10, space],
    ['a fractional index', 1.5, space],
    ['not a number', Number.NaN, space],
    ['no space', 1, undefined],
  ])('gives error with no request for %s', async (_name, index, given) => {
    const fake = createFakeFetch(() => ckanOk([]));
    const out = await queryAddressAt(pittsburghSpec, index, { fetch: fake.fetch }, given);
    expect(out).toEqual({ kind: 'error' });
    expect(fake.calls()).toBe(0);
  });

  it.each([0, 9])('asks for the row id first + %i', async (index) => {
    const fake = createFakeFetch(() => ckanOk([]));
    const out = await queryAddressAt(pittsburghSpec, index, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'unresolved' });
    expect(fake.calls()).toBe(1);
    expect(sqlOfUrl(fake.urls[0])).toContain(`l."_id" = ${100 + index}`);
  });
});

describe('querySampleSpace for a ckan spec', () => {
  async function spaceFor(lo: unknown, hi: unknown) {
    const fake = createFakeFetch(() => ckanOk([{ lo, hi }]));
    return { out: await querySampleSpace(pittsburghSpec, { fetch: fake.fetch }), fake };
  }

  it('gives size and first from lo and hi with one request', async () => {
    const { out, fake } = await spaceFor(5, 14);
    expect(out).toEqual({ kind: 'space', size: 10, first: 5 });
    expect(fake.calls()).toBe(1);
  });

  it('accepts a size of exactly 2^48 - 1', async () => {
    const { out } = await spaceFor(0, 2 ** 48 - 2);
    expect(out).toEqual({ kind: 'space', size: 2 ** 48 - 1, first: 0 });
  });

  it('gives bad-range for a size above 2^48 - 1', async () => {
    const { out } = await spaceFor(0, 2 ** 48 - 1);
    expect(out).toEqual({ kind: 'bad-range' });
  });

  it.each([
    ['lo above hi', 9, 3],
    ['a null range', null, null],
    ['a negative lo', -1, 4],
  ])('gives bad-range for %s', async (_name, lo, hi) => {
    expect((await spaceFor(lo, hi)).out).toEqual({ kind: 'bad-range' });
  });
});

describe('the app token on a ckan request', () => {
  it('is never sent, even when deps.appToken is set', async () => {
    const fake = createFakeFetch((url) =>
      url.pathname.endsWith('resource_show')
        ? { json: { success: true, result: { last_modified: '2024-01-01' } } }
        : ckanOk([{ n: 1, lo: 1, hi: 2 }]),
    );
    const deps = { fetch: fake.fetch, appToken: 'secret-token-value' };
    await queryCandidates(pittsburghSpec, '1=1', deps);
    await queryPartGroups(pittsburghSpec, deps);
    await queryCount(pittsburghSpec, undefined, deps);
    await queryLayerEditDate(pittsburghSpec, deps);
    await querySampleSpace(pittsburghSpec, deps);
    await queryAddressAt(pittsburghSpec, 0, deps, { size: 2, first: 1 });
    expect(fake.calls()).toBe(6);
    for (const headers of fake.requestHeaders) expect(Object.keys(headers)).not.toContain('x-app-token');
  });
});
