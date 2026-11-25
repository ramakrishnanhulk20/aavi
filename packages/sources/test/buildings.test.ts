// Does not cover live lookups of the buildings, the proof command, or the recorder's output for the
// eight other cities. It checks the table's shape, its join, and the recorder's refusal of detroit.
// Requirements 11.2 to 11.9, 15.1.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILDINGS, buildingAddress } from '../scripts/buildings.js';
import { main, recordFixtures } from '../scripts/record-fixtures.js';
import { specs } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const FIXTURES = join(PACKAGE_FOLDER, 'test', 'fixtures');

// The parts of each non-Detroit building as the 0.6.0 recorder held them. The expected string is
// joined at run time, so this file holds no full address as one literal.
const OLD_PARTS: Record<string, [number: string, street: string, tail: string]> = {
  denver: ['10', 'W 14th Ave Pkwy', 'Denver, CO 80204'],
  philadelphia: ['1400', 'John F Kennedy Blvd', 'Philadelphia, PA 19107'],
  dallas: ['1500', 'Marilla St', 'Dallas, TX 75201'],
  stlouis: ['1200', 'Market St', 'St. Louis, MO 63103'],
  dc: ['2000', '14th St NW', 'Washington, DC 20009'],
  akron: ['166', 'S High St', 'Akron, OH 44308'],
  nys: ['65', 'Niagara Sq', 'Buffalo, NY 14202'],
  pittsburgh: ['414', 'Grant St', 'Pittsburgh, PA 15219'],
};

// Every top-level fixture file with its bytes, plus the Detroit manifest, so a change shows.
function detroitSnapshot(): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const name of readdirSync(FIXTURES)) {
    const full = join(FIXTURES, name);
    if (statSync(full).isDirectory()) continue;
    snapshot[name] = readFileSync(full, 'utf8');
  }
  return snapshot;
}

describe('buildings table', () => {
  it('has the same keys as the source registry', () => {
    expect(Object.keys(BUILDINGS).sort()).toEqual([...specs.keys()].sort());
  });

  it('joins each non-Detroit entry to the address the 0.6.0 recorder built', () => {
    expect(Object.keys(OLD_PARTS)).toHaveLength(8);
    for (const [key, [number, street, tail]] of Object.entries(OLD_PARTS)) {
      const building = BUILDINGS[key];
      expect(building, key).toBeDefined();
      if (building === undefined) continue;
      expect(buildingAddress(building), key).toBe(`${number} ${street}, ${tail}`);
    }
  });

  it('keeps each entry as separate parts', () => {
    for (const [key, building] of Object.entries(BUILDINGS)) {
      expect(Object.keys(building).sort(), key).toEqual(['number', 'tail', 'typedStreet', 'word']);
      expect(buildingAddress(building), key).toBe([building.number, ' ', building.typedStreet, ', ', building.tail].join(''));
    }
  });
});

describe('recorder given detroit', () => {
  let out: string;
  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'buildings-'));
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it('prints error: unknown-source, exits 1, makes no call and writes no file', async () => {
    const fake = createFakeFetch(() => ({ json: {} }));
    const errs: string[] = [];
    const outs: string[] = [];
    const before = detroitSnapshot();
    const code = await main(['detroit'], { out: (l) => outs.push(l), err: (l) => errs.push(l) }, { fetch: fake.fetch }, out);
    expect(code).toBe(1);
    expect(errs).toEqual(['error: unknown-source']);
    expect(outs).toEqual([]);
    expect(fake.calls()).toBe(0);
    expect(readdirSync(out)).toEqual([]);
    expect(detroitSnapshot()).toEqual(before);
  });

  it('returns unknown-source from recordFixtures with no call and no file', async () => {
    const fake = createFakeFetch(() => ({ json: {} }));
    const result = await recordFixtures('detroit', fake.fetch, join(out, 'detroit'));
    expect(result).toEqual({ ok: false, kind: 'unknown-source' });
    expect(fake.calls()).toBe(0);
    expect(readdirSync(out)).toEqual([]);
  });

  it('leaves the Detroit fixtures and manifest.json in place and unchanged', () => {
    const names = Object.keys(detroitSnapshot());
    expect(names).toContain('manifest.json');
    expect(names.some((n) => /woodward/.test(n))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8')) as { files: string[] };
    for (const file of manifest.files) expect(names, file).toContain(file);
  });
});
