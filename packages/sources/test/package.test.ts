// Does not cover build, pack or workspace resolution. Task 14 checks those by running the commands.
import { readFileSync } from 'node:fs';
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
    expect(pkg.version).toBe('0.3.0');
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

  it('stamps the census with this version', async () => {
    const reply = JSON.parse(readFileSync(new URL('./fixtures/feed-census.json', import.meta.url), 'utf8')) as unknown;
    const fake = createFakeFetch(() => ({ json: reply }));
    const result = await census(detroitSpec, { fetch: fake.fetch });
    expect(result.version).toBe(pkg.version);
  });
});
