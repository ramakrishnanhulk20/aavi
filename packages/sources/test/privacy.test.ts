// Does not cover addresses written outside this repository, or text that is not a house number followed by street words.
// The scan also misses a lowercase address with no street-type word outside Markdown, such as "12 elm".
// Requirement 14.3, 14.5, 14.6, 14.8.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const PACKAGE = PACKAGE_FOLDER;
const SPEC_FOLDER = join(PACKAGE, '..', '..', '.kiro', 'specs', 'core-slice');
const FIXTURES = join(PACKAGE, 'test', 'fixtures');

// House number, optional letter or fraction, then street words on the same line.
const ADDRESS_SHAPE =
  /(?<![\w./-])(\d{1,6})(?:[A-Za-z]|\/\d+)?[ \t]+([A-Za-z][A-Za-z'.-]*(?:[ \t]+[A-Za-z][A-Za-z'.-]*)*)/g;

interface FixtureAddress {
  number: string;
  street: string;
}

// The two Fixture_Addresses, split into house number and street words.
const FIXTURE_ADDRESSES: FixtureAddress[] = [
  { number: '260', street: 'broadway' },
  { number: '2', street: 'woodward ave' },
];

const SCANNED_EXTENSIONS = new Set(['.ts', '.js', '.json', '.md', '.txt']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.git']);

interface Violation {
  file: string;
  text: string;
}

function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// Prose such as "100 runs" has the same shape as an address. A literal rule that flags
// every number followed by words also flags "200 with", "1 to" and "3 for", and no short
// word list covers them, so a match counts as an address only when a street type word
// appears, or, outside Markdown, when the first street word is capitalised.
const STREET_TYPES = new Set([
  'st', 'street', 'ave', 'avenue', 'rd', 'road', 'blvd', 'boulevard', 'dr', 'drive',
  'ln', 'lane', 'ct', 'court', 'pl', 'place', 'way', 'pkwy', 'parkway', 'hwy', 'ter', 'terrace',
]);

function looksLikeStreet(words: string, original: string, prose: boolean): boolean {
  if (!prose && /^[A-Z]/.test(original)) return true;
  return words.split(/[ .]+/).some((w) => STREET_TYPES.has(w));
}

function shapesIn(text: string, prose = false): { number: string; words: string; whole: string }[] {
  return [...text.matchAll(ADDRESS_SHAPE)]
    .filter((m) => looksLikeStreet(squash(m[2] ?? ''), m[2] ?? '', prose))
    .map((m) => ({
      number: m[1] ?? '',
      words: squash(m[2] ?? ''),
      whole: squash(m[0]),
    }));
}

function listFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRECTORIES.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...listFiles(full));
    else if (SCANNED_EXTENSIONS.has(name.slice(name.lastIndexOf('.')))) found.push(full);
  }
  return found;
}

function isFixture(root: string, file: string): boolean {
  return relative(root, file).split(sep).slice(0, 2).join('/') === 'test/fixtures';
}

// Street parts of every matchedAddress in the geocoder fixtures under `fixtureDir`.
function matchedForms(fixtureDir: string): Set<string> {
  const forms = new Set<string>();
  let names: string[] = [];
  try {
    names = readdirSync(fixtureDir).filter((n) => n.startsWith('geocode-') && n.endsWith('.json'));
  } catch {
    return forms;
  }
  for (const name of names) {
    const body = JSON.parse(readFileSync(join(fixtureDir, name), 'utf8')) as {
      result?: { addressMatches?: { matchedAddress?: string }[] };
    };
    for (const match of body.result?.addressMatches ?? []) {
      for (const shape of shapesIn(match.matchedAddress ?? '')) {
        if (FIXTURE_ADDRESSES.some((a) => a.number === shape.number)) forms.add(shape.whole);
      }
    }
  }
  return forms;
}

function allowedAnywhere(shape: { number: string; words: string }): boolean {
  const words = shape.words.replace(/\bavenue\b/, 'ave');
  return FIXTURE_ADDRESSES.some(
    (a) => a.number === shape.number && (words === a.street || words.startsWith(`${a.street} `)),
  );
}

function allowedInFixture(shape: { number: string; words: string; whole: string }, forms: Set<string>): boolean {
  if (forms.has(shape.whole)) return true;
  const firstWord = shape.words.split(' ')[0];
  return FIXTURE_ADDRESSES.some((a) => a.number === shape.number && a.street.split(' ')[0] === firstWord);
}

// `root` is the package root. Fixtures are the files under root/test/fixtures.
function scan(root: string, directories: string[]): Violation[] {
  const forms = matchedForms(join(root, 'test', 'fixtures'));
  const violations: Violation[] = [];
  for (const dir of directories) {
    for (const file of listFiles(dir)) {
      const fixture = isFixture(root, file);
      for (const shape of shapesIn(readFileSync(file, 'utf8'), file.endsWith('.md'))) {
        if (allowedAnywhere(shape)) continue;
        if (fixture && allowedInFixture(shape, forms)) continue;
        violations.push({ file, text: shape.whole });
      }
    }
  }
  return violations;
}

function assertClean(violations: Violation[]): void {
  if (violations.length === 0) return;
  throw new Error(
    `address-shaped text found:\n${violations.map((v) => `${v.file}: ${v.text}`).join('\n')}`,
  );
}

const letters = fc
  .array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')), { minLength: 4, maxLength: 9 })
  .map((chars) => chars.join(''));
const otherNumber = fc.integer({ min: 3, max: 99999 }).filter((n) => n !== 260);

function plantedLine(): string {
  const [num, word] = fc.sample(fc.tuple(otherNumber, letters), 1)[0] as [number, string];
  return `${num} ${word} street`;
}

describe('address privacy scan', () => {
  it('finds no address other than the allowed ones in the package or the spec folder', () => {
    assertClean(scan(PACKAGE, [PACKAGE, SPEC_FOLDER]));
  });

  it('names a planted offending file in its failure', () => {
    const temp = mkdtempSync(join(tmpdir(), 'privacy-'));
    try {
      const planted = join(temp, 'planted.ts');
      writeFileSync(planted, `// ${plantedLine()}\n`);
      const violations = scan(temp, [temp]);
      expect(violations.map((v) => v.file)).toEqual([planted]);
      expect(() => assertClean(violations)).toThrow(planted);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('names a planted offending fixture, and still allows the two Fixture_Addresses', () => {
    const temp = mkdtempSync(join(tmpdir(), 'privacy-'));
    try {
      const dir = join(temp, 'test', 'fixtures');
      mkdirSync(dir, { recursive: true });
      const planted = join(dir, 'planted.json');
      writeFileSync(planted, JSON.stringify({ a: plantedLine(), b: '260 Broadway, New York', c: '2 Woodward Ave, Detroit' }));
      const violations = scan(temp, [temp]);
      expect(violations.map((v) => v.file)).toEqual([planted]);
      expect(() => assertClean(violations)).toThrow(planted);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('allows a Fixture_Address street only with its own house number', () => {
    const temp = mkdtempSync(join(tmpdir(), 'privacy-'));
    try {
      const planted = join(temp, 'swapped.ts');
      writeFileSync(planted, `// ${fc.sample(otherNumber, 1)[0]} Broadway\n`);
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe('recorded fixtures', () => {
  const names = readdirSync(FIXTURES).filter((n) => n !== 'manifest.json');
  const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8')) as { files: string[] };

  it('lists every fixture file in the recorder manifest, and nothing else', () => {
    expect([...manifest.files].sort()).toEqual([...names].sort());
  });

  it('includes a Broadway fixture', () => {
    expect(names.some((n) => /broadway/.test(n))).toBe(true);
  });

  it('includes the three Woodward fixture kinds', () => {
    expect(names.some((n) => /^geocode-2-woodward\.json$/.test(n))).toBe(true);
    expect(names.some((n) => /^feed-candidates-2-woodward\.json$/.test(n))).toBe(true);
    expect(names.some((n) => /^geocode-candidate-\d+-2-woodward\.json$/.test(n))).toBe(true);
  });
});
