// Covers the first bytes of src/census.ts only. It does not cover what the file does
// (see census.test.ts) or any other source file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

describe('src/census.ts', () => {
  it('starts with no byte-order mark', () => {
    const bytes = readFileSync(`${PACKAGE_FOLDER}src/census.ts`);
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  });

  it('has no comment line repeated directly after itself', () => {
    const lines = readFileSync(`${PACKAGE_FOLDER}src/census.ts`, 'utf8').split(/\r?\n/);
    const repeats = lines.filter(
      (line, i) => i > 0 && line.trim().startsWith('//') && line.trim() === lines[i - 1]?.trim(),
    );
    expect(repeats).toEqual([]);
  });
});
