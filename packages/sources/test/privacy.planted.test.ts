// Does not cover the real repository tree, the pinned buildings, or the allowances for the Known_Nine.
// It plants lines in a temporary tree and checks only that the scan names the planted file.
// Requirement 9.4, 9.5, 9.7.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scan } from './helpers/privacyScan.js';

// Built from parts at run time so no whole address sits in this source.
function planted(number: string, ...words: string[]): string {
  return [number, ...words].join(' ');
}

const HOME = planted('7731', 'Larkspur', 'Ct');
const OTHER_CITY_BUILDING = { key: 'tenthcity', number: '88', typedStreet: ['Quarry', 'Rd'].join(' ') };

let root: string;

function put(relativePath: string, line: string): string {
  const file = join(root, ...relativePath.split('/'));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `{"note": "${line}"}\n`);
  return file;
}

function reported(cities = [] as typeof OTHER_CITY_BUILDING[]): string[] {
  return [...new Set(scan(root, [root], cities).map((v) => v.file))];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planted-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('planted address-shaped lines', () => {
  it.each([
    'src/anything.ts',
    'scripts/anything.ts',
    'test/fixtures/detroit/extra.json',
    'test/fixtures/extra.json',
    'sources/unlisted.json',
    'docs/notes.md',
  ])('reports %s', (path) => {
    const file = put(path, HOME);
    expect(reported()).toEqual([file]);
  });

  it('reports a city building planted in another city folder', () => {
    const own = put('test/fixtures/tenthcity/a.json', planted('88', 'Quarry', 'Rd'));
    const stray = put('test/fixtures/dallas/a.json', planted('88', 'Quarry', 'Rd'));
    expect(reported([OTHER_CITY_BUILDING])).toEqual([stray]);
    expect(reported([OTHER_CITY_BUILDING])).not.toContain(own);
  });

  it('reports only the planted file among clean ones', () => {
    put('src/clean.ts', 'no street here');
    const file = put('src/dirty.ts', HOME);
    expect(reported()).toEqual([file]);
  });

  it('removes the temporary tree afterwards', () => {
    const dir = root;
    put('src/x.ts', HOME);
    rmSync(dir, { recursive: true, force: true });
    expect(existsSync(dir)).toBe(false);
    root = mkdtempSync(join(tmpdir(), 'planted-'));
  });
});
