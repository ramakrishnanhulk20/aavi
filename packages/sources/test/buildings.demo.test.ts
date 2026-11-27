// Does not cover whether the demo addresses resolve live, or the proof command that looks them up.
// It checks the table and the files that must stay clear of it.
// Requirement 14.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEMO } from '../scripts/buildings.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const SCRIPTS = join(PACKAGE_FOLDER, 'scripts');
const FIXTURES = join(PACKAGE_FOLDER, 'test', 'fixtures');

// The expected values are written as parts so this file holds no full address literal.
const EXPECTED = [
  { number: '10062', typedStreet: 'Yosemite St', word: 'YOSEMITE', tail: 'Detroit, MI 48204', expectedClass: 'lead' },
  { number: '13651', typedStreet: ['E', 'McNichols', 'Rd'].join(' '), word: 'MCNICHOLS', tail: 'Detroit, MI 48205', expectedClass: 'unknown' },
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

function literalsIn(source: string): string[] {
  const out: string[] = [];
  for (const line of source.split('\n')) {
    const code = line.replace(/\/\/.*$/, '');
    for (const m of code.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)) out.push(m[2] ?? '');
  }
  return out;
}

describe('the demo table', () => {
  it('holds the two entries of Requirement 14, in order', () => {
    expect(DEMO).toHaveLength(2);
    expect(DEMO.map((d) => ({ ...d }))).toEqual(EXPECTED);
  });

  it('holds no full street address as one text literal in scripts/buildings.ts', () => {
    const literals = literalsIn(readFileSync(join(SCRIPTS, 'buildings.ts'), 'utf8'));
    expect(literals.length).toBeGreaterThan(0);
    const whole = /^\s*\d+[A-Za-z]?\s+\S/;
    expect(literals.filter((l) => whole.test(l))).toEqual([]);
    for (const d of EXPECTED) {
      expect(literals.filter((l) => l.includes(d.number) && l.toLowerCase().includes(d.word.toLowerCase()))).toEqual([]);
    }
  });

  it('is not imported by record-fixtures.ts', () => {
    const source = readFileSync(join(SCRIPTS, 'record-fixtures.ts'), 'utf8');
    expect(source).not.toMatch(/\bDEMO\b/);
  });

  it('appears in no fixture file', () => {
    const files = filesUnder(FIXTURES);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(file, 'utf8').toLowerCase();
      for (const d of EXPECTED) {
        const shape = new RegExp(`${d.number}[^a-z0-9]{1,3}(?:[a-z]\\.?\\s+)?${d.word.toLowerCase()}`);
        expect(shape.test(text), file).toBe(false);
      }
    }
  });
});
