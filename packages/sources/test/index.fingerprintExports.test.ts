// Does not cover what the fingerprint functions compute. feed.fieldFingerprint.property.test.ts does that.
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

describe('package entry exports the field fingerprint', () => {
  it('exports both functions from the source entry', () => {
    const entry = source as Record<string, unknown>;
    expect(typeof entry['fieldFingerprint']).toBe('function');
    expect(typeof entry['fingerprintFields']).toBe('function');
  });

  it('exports both functions from the built entry named by the exports map', async () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'package.json'), 'utf8')) as PackageExports;
    const target = join(PACKAGE_FOLDER, pkg.exports['.'].default);
    const built = (await import(pathToFileURL(target).href)) as Record<string, unknown>;
    expect(typeof built['fieldFingerprint']).toBe('function');
    expect(typeof built['fingerprintFields']).toBe('function');
  });

  it('lets a FieldInfo value be typed from the entry', () => {
    const field: FieldInfo = { name: 'ADDRESS', type: 'text' } as FieldInfo;
    expect(field.name).toBe('ADDRESS');
  });
});
