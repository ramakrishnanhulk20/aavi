// Feature: m8-fixes-2, C5: the written accuracy files carry the engine version
// Calls the writer functions only. It does not run the live script, does not check the table layout,
// and does not check how `main` passes the version on.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  emptyCounts,
  engineVersion,
  formatAccuracyJson,
  formatAccuracyMarkdown,
  withVerdict,
} from '../scripts/accuracy.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const RUN_AT = '2000-01-01T00:00:00.000Z';
const cities = [withVerdict({ ...emptyCounts('detroit'), drawn: 3, sameRecord: 3 })];

const versionArb = fc.stringMatching(/^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}(-[a-z0-9]{1,6})?$/);
const distinctVersions = fc.tuple(versionArb, versionArb).filter(([a, b]) => a !== b);

const markdown = (version: string): string => formatAccuracyMarkdown(cities, RUN_AT, 5, version);
const json = (version: string): string => formatAccuracyJson(cities, RUN_AT, 5, version);

describe('accuracy files carry the engine version', () => {
  it('holds any version in the Markdown and the JSON, and a different version gives different output', () => {
    fc.assert(
      fc.property(distinctVersions, ([a, b]) => {
        expect(markdown(a)).toContain(a);
        expect(markdown(a)).not.toBe(markdown(b));
        expect((JSON.parse(json(a)) as { version?: string }).version).toBe(a);
        expect(json(a)).not.toBe(json(b));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('carries the version read from package.json', () => {
    const path = fileURLToPath(new URL('../package.json', import.meta.url));
    const expected = (JSON.parse(readFileSync(path, 'utf8')) as { version: string }).version;
    const read = engineVersion();
    expect(read).toBe(expected);
    expect(markdown(read)).toContain(expected);
    expect((JSON.parse(json(read)) as { version?: string }).version).toBe(expected);
  });
});
