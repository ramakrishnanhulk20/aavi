// Does not cover the build or workspace resolution. The pack test needs a built dist only
// to the extent npm pack includes it; it does not inspect the tarball contents.
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { census } from '../src/census.js';
import { detroitSpec } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

interface PackageJson {
  name: string;
  version: string;
  type: string;
  engines: { node: string };
  dependencies?: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  files: string[];
}

const pkg = JSON.parse(readFileSync(`${PACKAGE_FOLDER}/package.json`, 'utf8')) as PackageJson;

describe('package.json', () => {
  it('names the package and version', () => {
    expect(pkg.name).toBe('@aavi/sources');
    expect(pkg.version).toBe('0.11.0');
  });

  it('has the same version in package.json and the root lockfile entry', () => {
    const lock = JSON.parse(readFileSync(`${PACKAGE_FOLDER}/../../package-lock.json`, 'utf8')) as {
      packages: Record<string, { version?: string } | undefined>;
    };
    const lockVersion = lock.packages['packages/sources']?.version;
    if (lockVersion !== pkg.version) {
      throw new Error(
        `Version mismatch: packages/sources/package.json says ${pkg.version} but package-lock.json says ${String(lockVersion)}`,
      );
    }
    expect(lockVersion).toBe(pkg.version);
  });

  it('is an ES module that needs Node 22 or newer', () => {
    expect(pkg.type).toBe('module');
    expect(pkg.engines.node).toBe('>=22');
  });

  it('has no runtime dependencies', () => {
    expect(pkg.dependencies ?? {}).toEqual({});
  });

  it('lists vitest and fast-check only as dev dependencies', () => {
    expect(Object.keys(pkg.devDependencies)).toEqual(expect.arrayContaining(['vitest', 'fast-check']));
    expect(pkg.dependencies?.vitest).toBeUndefined();
    expect(pkg.dependencies?.['fast-check']).toBeUndefined();
  });

  it('defines the census, lookup and sample scripts', () => {
    for (const name of ['census', 'lookup', 'sample']) {
      expect(typeof pkg.scripts[name]).toBe('string');
      expect(pkg.scripts[name]).not.toBe('');
    }
  });

  it('publishes dist and sources but not the fixture recorder', () => {
    expect(pkg.files).toEqual(['dist', 'sources', '!dist/scripts/record-fixtures.*']);
  });

  it('packs as a 0.11.0 package and leaves no tarball behind', () => {
    const root = `${PACKAGE_FOLDER}/../..`;
    const dest = mkdtempSync(join(tmpdir(), 'aavi-pack-'));
    try {
      const out = execSync(`npm pack -w @aavi/sources --json --pack-destination "${dest}"`, {
        cwd: root,
        encoding: 'utf8',
      });
      const packed = JSON.parse(out) as { name: string; version: string; filename: string }[];
      expect(packed).toHaveLength(1);
      expect(packed[0]?.name).toBe('@aavi/sources');
      expect(packed[0]?.version).toBe('0.11.0');
      expect(packed[0]?.filename).toContain('0.11.0');
      expect(existsSync(join(dest, basename(packed[0]?.filename ?? '')))).toBe(true);
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  }, 120_000);

  it('lists every name in the root .env.example with an empty value and no public prefix', () => {
    const text = readFileSync(`${PACKAGE_FOLDER}/../../.env.example`, 'utf8');
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
    expect(lines).toEqual([
      'SOCRATA_APP_TOKEN=',
      'DATABASE_URL=',
      'KV_REST_API_URL=',
      'KV_REST_API_TOKEN=',
      'DATABASE_OWNER_URL=',
      'WRITER_URL=',
      'READER_URL=',
    ]);
    expect(lines.some((line) => line.startsWith('NEXT_PUBLIC_'))).toBe(false);
  });

  it('stamps the census with this version', async () => {
    const reply = JSON.parse(readFileSync(new URL('./fixtures/feed-census.json', import.meta.url), 'utf8')) as unknown;
    const fake = createFakeFetch(() => ({ json: reply }));
    const result = await census(detroitSpec, { fetch: fake.fetch });
    expect(result.version).toBe(pkg.version);
  });
});
