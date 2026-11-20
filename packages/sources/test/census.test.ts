// Does not cover the live Feed or arbitrary generated groups.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { census, CensusError } from '../src/census.js';
import { queryCount } from '../src/feed.js';
import { detroitSpec } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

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
    expect(onDisk.version).toBe('0.4.0');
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
