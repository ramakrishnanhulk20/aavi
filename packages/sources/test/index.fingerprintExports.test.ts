// Does not cover what the fingerprint functions compute. feed.fieldFingerprint.property.test.ts and
// feed.specFingerprint.test.ts do that.
// It checks only that the Crew App can import them from the package entry, source and built.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as source from '../src/index.js';
import type { FieldInfo } from '../src/index.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

// Compile-time check: the type must resolve from the entry. `tsc` fails if it does not.
export type FieldInfoFromEntry = FieldInfo;

interface PackageExports {
  exports: { '.': { default: string } };
}

function expectFingerprintNames(entry: Record<string, unknown>): void {
  expect(typeof entry['fieldFingerprint']).toBe('function');
  expect(typeof entry['fieldCoverage']).toBe('function');
  expect(typeof entry['specFingerprint']).toBe('function');
  expect(entry['fingerprintFields']).toBeUndefined();
}

describe('package entry exports the field fingerprint', () => {
  it('exports the three functions from the source entry and no fingerprintFields', () => {
    expectFingerprintNames(source as Record<string, unknown>);
  });

  it('exports the same names from the built entry named by the exports map', async () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'package.json'), 'utf8')) as PackageExports;
    const target = join(PACKAGE_FOLDER, pkg.exports['.'].default);
    const built = (await import(pathToFileURL(target).href)) as Record<string, unknown>;
    expectFingerprintNames(built);
  });

  it('lets a FieldInfo value be typed from the entry', () => {
    const field: FieldInfo = { name: 'ADDRESS', type: 'text' } as FieldInfo;
    expect(field.name).toBe('ADDRESS');
  });
});
