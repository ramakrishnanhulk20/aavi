// Does not cover the count and sample queries or the where clause. The property file covers
// outFields for generated specs. Network faults are scripted, not recorded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_GROUPS,
  queryCandidates,
  queryGroupedCounts,
  queryLayerEditDate,
  queryPartGroups,
} from '../src/feed.js';
import { TIMEOUT_MS } from '../src/net.js';
import { detroitSpec } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

afterEach(() => {
  vi.useRealTimers();
});

const WHOLE = 'FEDERALCLASSIFICATION';
const UTILITY = 'PUBLICMATERIAL';
const HOME = 'PRIVATEMATERIAL';

const { utilitySide: _u, homeSide: _h, ...withoutSides } = detroitSpec;
const noSideSpec: SourceSpec = withoutSides;

function feature(n: number): { attributes: Record<string, unknown> } {
  return { attributes: { [detroitSpec.addressField]: `${n} TEST ST`, [WHOLE]: 'Lead Status Unknown' } };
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
      'PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL',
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
    expect(paramsOf(fake.urls[0]).get('outFields')).toBe(`${detroitSpec.addressField},${WHOLE}`);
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
