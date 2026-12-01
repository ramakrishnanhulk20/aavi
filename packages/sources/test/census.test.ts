// Does not cover the live Feed or arbitrary generated groups.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { census, CensusError } from '../src/census.js';
import { queryCount } from '../src/feed.js';
import { detroitSpec, specFor } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { createCkanServer } from './helpers/ckanServer.js';

// The real package.json is valid, so a bad version can only be reached by replacing
// what packageVersion returns. Unset, the mock reads the real file.
const versionOverride = vi.hoisted(() => ({ active: false, value: undefined as unknown }));
vi.mock('../src/version.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/version.js')>();
  return {
    ...original,
    packageVersion: () => {
      if (!versionOverride.active) return original.packageVersion();
      const v = versionOverride.value;
      if (typeof v !== 'string' || v.trim() === '') {
        throw new Error('the package version could not be read');
      }
      return v;
    },
  };
});

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

const censusReply = fixture('feed-census.json');
const countReply = fixture('feed-count.json');

async function kindOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof CensusError ? error.kind : `other:${String(error)}`;
  }
}

describe('census from recorded fixtures', () => {
  it('gives the recorded totals and class counts', async () => {
    const fake = createFakeFetch(() => ({ json: censusReply }));
    const when = new Date('2025-01-02T03:04:05.678Z');
    const result = await census(detroitSpec, { fetch: fake.fetch, now: () => when });

    expect(result.source).toBe(detroitSpec.key);
    expect(result.takenAt).toBe('2025-01-02T03:04:05.678Z');
    expect(result.total).toBe(253950);
    expect(result.counts).toEqual({
      lead: 17095,
      'galvanized-requiring-replacement': 1777,
      unknown: 203740,
      'non-lead': 31338,
    });
    expect(result.rawCounts).toEqual({
      'Non-Lead': 31338,
      Galvanized: 1777,
      '': 8,
      'Lead Status Unknown': 203732,
      Lead: 17095,
    });
  });

  it('matches the recorded count-only reply', async () => {
    const countFake = createFakeFetch(() => ({ json: countReply }));
    const outcome = await queryCount(detroitSpec, undefined, { fetch: countFake.fetch });
    expect(outcome).toEqual({ kind: 'count', count: 253950 });

    const censusFake = createFakeFetch(() => ({ json: censusReply }));
    const result = await census(detroitSpec, { fetch: censusFake.fetch });
    expect(result.total).toBe(253950);
  });

  it('reads the version from package.json', async () => {
    const fake = createFakeFetch(() => ({ json: censusReply }));
    const result = await census(detroitSpec, { fetch: fake.fetch });
    const onDisk = JSON.parse(readFileSync(`${PACKAGE_FOLDER}/package.json`, 'utf8')) as { version: string };
    expect(onDisk.version).toBe('0.10.0');
    expect(result.version).toBe(onDisk.version);
  });
});

describe('census with a cut-short whole-line list', () => {
  const groupFeature = (i: number) => ({ attributes: { FEDERALCLASSIFICATION: 'Value ' + i, n: 1 } });

  it('gives too-many-groups and no counts when exceededTransferLimit is true', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [groupFeature(1)], exceededTransferLimit: true } }));
    const error = await census(detroitSpec, { fetch: fake.fetch }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
    expect((error as CensusError).message).toBe('too-many-groups');
  });

  it('gives too-many-groups and no counts for more than 1000 groups', async () => {
    const features = Array.from({ length: 1001 }, (_, i) => groupFeature(i));
    const fake = createFakeFetch(() => ({ json: { features } }));
    const error = await census(detroitSpec, { fetch: fake.fetch }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
    expect((error as CensusError).message).toBe('too-many-groups');
  });

  it('accepts exactly 1000 groups', async () => {
    const features = Array.from({ length: 1000 }, (_, i) => groupFeature(i));
    const fake = createFakeFetch(() => ({ json: { features } }));
    const result = await census(detroitSpec, { fetch: fake.fetch });
    expect(result.total).toBe(1000);
  });
});

describe('census rejections', () => {
  it('rejects an error object with feed-error', async () => {
    const fake = createFakeFetch(() => ({ json: { error: { code: 400, message: 'Invalid query' } } }));
    expect(await kindOf(census(detroitSpec, { fetch: fake.fetch }))).toBe('feed-error');
  });

  it('rejects invalid JSON with bad-json', async () => {
    const fake = createFakeFetch(() => ({ fault: 'malformed-json' }));
    expect(await kindOf(census(detroitSpec, { fetch: fake.fetch }))).toBe('bad-json');
  });

  it('rejects an oversize body with transport-limit', async () => {
    const fake = createFakeFetch(() => ({ fault: 'oversize-body' }));
    expect(await kindOf(census(detroitSpec, { fetch: fake.fetch }))).toBe('transport-limit');
  });

  it('missing or non-string version rejects the census', async () => {
    versionOverride.active = true;
    try {
      for (const bad of [undefined, null, 42, {}, '', ' ', '\t\n']) {
        versionOverride.value = bad;
        const fake = createFakeFetch(() => ({ json: censusReply }));
        expect(await kindOf(census(detroitSpec, { fetch: fake.fetch }))).toBe('no-version');
        expect(fake.calls()).toBe(0);
      }
    } finally {
      versionOverride.active = false;
    }
  });

  it('a blank version writes nothing to the console or stdout', async () => {
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(process.stdout, 'write'),
      vi.spyOn(process.stderr, 'write'),
    ];
    versionOverride.active = true;
    versionOverride.value = '  ';
    try {
      const fake = createFakeFetch(() => ({ json: censusReply }));
      expect(await kindOf(census(detroitSpec, { fetch: fake.fetch }))).toBe('no-version');
      expect(fake.calls()).toBe(0);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      versionOverride.active = false;
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe('census group counts on Socrata and ArcGIS', () => {
  const nysSpec = specFor('nys')!;
  const socrataRows = (count: number) =>
    Array.from({ length: count }, (_, i) => (i === 0 ? { n: '2' } : { sl_category: 'Value ' + i, n: '1' }));

  async function failure(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => undefined,
      (e: unknown) => e,
    );
  }

  it('accepts a Socrata group count of 1150 and counts a blank group under the empty key', async () => {
    const fake = createFakeFetch(() => ({ json: socrataRows(1150) }));
    const result = await census(nysSpec, { fetch: fake.fetch });
    expect(result.total).toBe(1151);
    expect(result.counts.unknown).toBe(1151);
    expect(result.rawCounts['']).toBe(2);
    expect(Object.keys(result.rawCounts)).toHaveLength(1150);
  });

  it('gives too-many-groups and no counts for a Socrata group count of 5001', async () => {
    const fake = createFakeFetch(() => ({ json: socrataRows(5001) }));
    const error = await failure(census(nysSpec, { fetch: fake.fetch }));
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
  });

  it('accepts exactly a Socrata group count of 5000', async () => {
    const fake = createFakeFetch(() => ({ json: socrataRows(5000) }));
    const result = await census(nysSpec, { fetch: fake.fetch });
    expect(result.total).toBe(5001);
  });

  it('gives too-many-groups and no counts for an ArcGIS group count of 1001', async () => {
    const features = Array.from({ length: 1001 }, (_, i) => ({ attributes: { FEDERALCLASSIFICATION: 'Value ' + i, n: 1 } }));
    const fake = createFakeFetch(() => ({ json: { features } }));
    const error = await failure(census(detroitSpec, { fetch: fake.fetch }));
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
  });

  it('gives bad-count when a Socrata group n is not a plain whole-number text', async () => {
    for (const bad of ['', '-1', '1.5', '01', '1e3', ' 5', '9007199254740993', 5, null]) {
      const rows = [{ sl_category: 'Lead', n: '3' }, { sl_category: 'Non-Lead', n: bad }];
      const fake = createFakeFetch(() => ({ json: rows }));
      expect(await kindOf(census(nysSpec, { fetch: fake.fetch }))).toBe('bad-count');
    }
    const missing = createFakeFetch(() => ({ json: [{ sl_category: 'Lead' }] }));
    expect(await kindOf(census(nysSpec, { fetch: missing.fetch }))).toBe('bad-count');
  });

  it('gives a named error and no counts when the grouped call times out', async () => {
    const fast = { ...nysSpec, groupTimeoutMs: 1000 };
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const error = await failure(census(fast, { fetch: fake.fetch }));
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('transport-limit');
  });
});

describe('census group counts on CKAN', () => {
  const pittsburgh = specFor('pittsburgh')!;

  // Each group differs on the utility side, so every record is its own group.
  const ckanGroups = (count: number) => ({
    success: true,
    result: {
      records: Array.from({ length: count }, (_, i) => ({ public_status: 'Value ' + i, private_status: 'LEAD', n: 1 })),
    },
  });

  async function failure(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => undefined,
      (e: unknown) => e,
    );
  }

  it('accepts exactly 5000 groups', async () => {
    const fake = createFakeFetch(() => ({ json: ckanGroups(5000) }));
    const result = await census(pittsburgh, { fetch: fake.fetch });
    expect(result.total).toBe(5000);
    expect(result.counts.lead).toBe(5000);
  });

  it('gives too-many-groups and no counts for 5001 groups', async () => {
    const fake = createFakeFetch(() => ({ json: ckanGroups(5001) }));
    const error = await failure(census(pittsburgh, { fetch: fake.fetch }));
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('too-many-groups');
    expect(error).not.toHaveProperty('counts');
  });

  it('gives bad-count when a group n is not a whole count', async () => {
    for (const bad of ['3', '', -1, 1.5, null, undefined, Number.MAX_SAFE_INTEGER + 2]) {
      const records = [
        { public_status: 'LEAD', private_status: 'LEAD', n: 3 },
        { public_status: 'NOT LEAD', private_status: 'NOT LEAD', n: bad },
      ];
      const fake = createFakeFetch(() => ({ json: { success: true, result: { records } } }));
      expect(await kindOf(census(pittsburgh, { fetch: fake.fetch }))).toBe('bad-count');
    }
  });

  it('gives a named error and no counts when the grouped call times out', async () => {
    const fast = { ...pittsburgh, groupTimeoutMs: 1000 };
    const fake = createFakeFetch(() => ({ fault: 'timeout' }));
    const error = await failure(census(fast, { fetch: fake.fetch }));
    expect(error).toBeInstanceOf(CensusError);
    expect((error as CensusError).kind).toBe('transport-limit');
  });

  it('counts both sides together and names the basis combined sides', async () => {
    const server = createCkanServer({
      leadResource: pittsburgh.resource as string,
      leadRows: [
        { public_status: 'LEAD', private_status: 'NOT LEAD' },
        { public_status: 'NOT LEAD', private_status: 'NOT LEAD' },
        { public_status: 'NOT LEAD', private_status: 'NOT LEAD' },
        { public_status: 'NOT LEAD', private_status: 'UNKNOWN' },
        { public_status: 'NOT LEAD', private_status: 'typo' },
      ],
    });
    const result = await census(pittsburgh, { fetch: server.fetch });
    expect(result.basis).toBe('combined sides');
    expect(result.total).toBe(5);
    expect(result.counts.lead).toBe(1);
    expect(result.counts['non-lead']).toBe(2);
    expect(result.counts.unknown).toBe(2);
  });
});
