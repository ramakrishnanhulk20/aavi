// Does not cover the build, the pack output or the census stamp. package.test.ts holds those checks.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

describe('engine package version', () => {
  it('is 0.11.2 in package.json and in the root lockfile entry', () => {
    const pkg = JSON.parse(readFileSync(`${PACKAGE_FOLDER}/package.json`, 'utf8')) as { version: string };
    const lock = JSON.parse(readFileSync(`${PACKAGE_FOLDER}/../../package-lock.json`, 'utf8')) as {
      packages: Record<string, { version?: string } | undefined>;
    };
    expect(pkg.version).toBe('0.11.2');
    expect(lock.packages['packages/sources']?.version).toBe('0.11.2');
  });
});
