// Does not cover addresses written outside this repository, or text that is not a house number followed by street words.
// The scan also misses a lowercase address with no street-type word outside Markdown, such as "12 elm".
// Requirement 14.3, 14.5, 14.6, 14.8.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO } from '../scripts/buildings.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const PACKAGE = PACKAGE_FOLDER;
const SPECS_FOLDER = join(PACKAGE, '..', '..', '.kiro', 'specs');
const FIXTURES = join(PACKAGE, 'test', 'fixtures');

// A street word is letters, or an ordinal such as 5th or 14TH, so numbered streets are seen.
const WORD = "(?:[A-Za-z][A-Za-z'.-]*|\\d+(?:[Ss][Tt]|[Nn][Dd]|[Rr][Dd]|[Tt][Hh])(?![A-Za-z]))";
// House number, optional letter or fraction, then street words on the same line.
const ADDRESS_SHAPE = new RegExp(`(?<![\\w./-])(\\d{1,6})(?:[A-Za-z]|\\/\\d+)?[ \\t]+(${WORD}(?:[ \\t]+${WORD})*)`, 'g');

interface Building {
  key: string;
  number: string;
  words: string;
}

// The only public buildings the repo may name. Written here and not read from any fixture,
// so the scan never trusts the data it checks. Detroit has no folder: its two buildings
// are the top-level fixture files.
const BUILDINGS: Building[] = [
  { key: 'detroit', number: '2', words: 'woodward' },
  { key: 'detroit', number: '2', words: 'woodward ave' },
  { key: 'detroit', number: '2', words: 'woodward avenue' },
  { key: 'detroit', number: '260', words: 'broadway' },
  { key: 'denver', number: '10', words: 'w 14th ave' },
  { key: 'denver', number: '10', words: 'w 14th ave pkwy' },
  { key: 'denver', number: '10', words: 'w 14th avenue pkwy' },
  { key: 'philadelphia', number: '1400', words: 'john f kennedy bl' },
  { key: 'philadelphia', number: '1400', words: 'john f kennedy blv' },
  { key: 'philadelphia', number: '1400', words: 'john f kennedy blvd' },
  { key: 'dallas', number: '1500', words: 'marilla st' },
  { key: 'stlouis', number: '1200', words: 'market st' },
  { key: 'dc', number: '2000', words: '14th st nw' },
  { key: 'akron', number: '166', words: 's high st' },
  { key: 'pittsburgh', number: '414', words: 'grant st' },
  { key: 'pittsburgh', number: '414', words: 'grant street' },
  { key: 'nys', number: '65', words: 'niagara sq' },
  { key: 'nys', number: '65', words: 'niagara square' },
];

// The two demo addresses of the proof command. They are allowed wherever the nine buildings are
// allowed except the fixtures, which hold public buildings only, and nowhere else.
const DEMO_ADDRESSES: Building[] = DEMO.map((d) => ({
  key: 'demo',
  number: d.number,
  words: squash(d.typedStreet),
}));

// The Census geocoder's own two matches for the public "260 Broadway, New York" query. They are
// the more-than-one-address fixture, hold no record and no class, and are allowed in that one file.
const BROADWAY_MATCHES_FILE = 'test/fixtures/geocode-260-broadway.json';
const BROADWAY_MATCHES: Building[] = [
  { key: 'detroit', number: '260', words: 'e broadway' },
  { key: 'detroit', number: '260', words: 'w broadway' },
];

// Wrong forms of two public buildings that the address-match spec quotes to show how the Geocoder
// corrects them (a stray direction, a wrong street type). They are allowed in spec Markdown only,
// never in a fixture, a script or a test source. Joined from parts so this file holds no literal.
const SPEC_TYPED_VARIANTS: Building[] = [
  { key: 'dallas', number: '1500', words: ['n', 'marilla', 'st'].join(' ') },
  { key: 'stlouis', number: '1200', words: ['market', 'ave'].join(' ') },
];

const SCANNED_EXTENSIONS = new Set(['.ts', '.js', '.json', '.md', '.txt']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.git', '.vitest']);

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
// appears, or, outside Markdown, when the first street word is capitalised. An ordinal
// first word ("5th") is rare in prose, so it always counts.
const STREET_TYPES = new Set([
  'st', 'street', 'ave', 'avenue', 'rd', 'road', 'blvd', 'boulevard', 'dr', 'drive',
  'ln', 'lane', 'ct', 'court', 'pl', 'place', 'way', 'pkwy', 'parkway', 'hwy', 'ter', 'terrace',
]);

function looksLikeStreet(words: string, original: string, prose: boolean): boolean {
  if (/^\d/.test(original)) return true;
  if (!prose && /^[A-Z]/.test(original)) return true;
  return words.split(/[ .]+/).some((w) => STREET_TYPES.has(w));
}

// A closing quote or full stop right after the last street word is not part of the street.
function trimEnd(text: string): string {
  return text.replace(/[' .-]+$/, '');
}

interface Shape {
  number: string;
  words: string;
  whole: string;
}

function shapesIn(text: string, prose = false): Shape[] {
  return [...text.matchAll(ADDRESS_SHAPE)]
    // The SQL always-true clause "1=1 AND ..." is not a house number.
    .filter((m) => text.slice(Math.max(0, (m.index ?? 0) - 2), m.index) !== '1=')
    .filter((m) => looksLikeStreet(squash(m[2] ?? ''), m[2] ?? '', prose))
    .map((m) => ({
      number: m[1] ?? '',
      words: trimEnd(squash(m[2] ?? '')),
      whole: trimEnd(squash(m[0])),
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

// Only the closing words of the listed forms. "falls" and the like are left out on purpose.
const FORM_ENDINGS = new Set([
  'st', 'street', 'ave', 'avenue', 'sq', 'square', 'blvd', 'bl', 'blv', 'pkwy', 'nw', 'ne', 'sw', 'se',
]);

// Test prose may carry a building's address followed by more words, such as "2 Woodward Ave gives an
// answer". That is allowed only when the form ends in a street type or quadrant, and only on a word
// boundary. A form such as "woodward" or "broadway" has no such ending, so it stays equality-only.
function isBuilding(shape: Shape, building: Building): boolean {
  if (shape.number !== building.number) return false;
  if (shape.words === building.words) return true;
  const last = building.words.slice(building.words.lastIndexOf(' ') + 1);
  return FORM_ENDINGS.has(last) && shape.words.startsWith(`${building.words} `);
}

// Which buildings a file may hold. A city folder holds its own. Top-level fixture files hold
// Detroit's two. Test sources, scripts/buildings.ts and spec Markdown may hold any. Every other
// file holds none.
function buildingsAllowedIn(root: string, file: string): Building[] {
  const parts = relative(root, file).split(sep);
  if (parts.join('/') === BROADWAY_MATCHES_FILE) {
    return [...BUILDINGS.filter((b) => b.key === 'detroit'), ...BROADWAY_MATCHES];
  }
  if (parts[0] === 'test' && parts[1] === 'fixtures') {
    const key = parts.length === 3 ? 'detroit' : parts[2];
    return BUILDINGS.filter((b) => b.key === key);
  }
  if (parts[0] === 'test' && file.endsWith('.ts')) return [...BUILDINGS, ...DEMO_ADDRESSES];
  if (parts.join('/') === 'scripts/buildings.ts') return [...BUILDINGS, ...DEMO_ADDRESSES];
  if (parts[0] === '..' && parts[1] === '..' && parts[2] === '.kiro' && parts[3] === 'specs' && file.endsWith('.md')) {
    return [...BUILDINGS, ...DEMO_ADDRESSES, ...SPEC_TYPED_VARIANTS];
  }
  return [];
}

// Akron's layer is named "<year> Ohio EPA ...". Only a four-digit year before "Ohio EPA" counts,
// and only in that one file.
function isAkronLayerName(root: string, file: string, shape: Shape): boolean {
  return (
    relative(root, file).split(sep).join('/') === 'test/fixtures/akron/layer.json' &&
    /^\d{4}$/.test(shape.number) &&
    /^ohio epa(?: |$)/.test(shape.words)
  );
}

// SQL text in test sources reads "<id> LIMIT 1", which has an address shape. Only the bare keyword counts.
function isSqlLimit(root: string, file: string, shape: Shape): boolean {
  return relative(root, file).split(sep)[0] === 'test' && file.endsWith('.ts') && shape.words === 'limit';
}

// where.test.ts checks LIKE patterns built from a house number and a street prefix cut at the
// street name. They are query strings, not records, and the numbers are not the buildings' own.
// The allowance is that one file and two number and street pairs, joined here so this file
// holds no address literal.
const WHERE_PATTERNS = [['1', 'broadway'], ['65', 'niagara']].map((pair) => pair.join(' '));

function isWherePattern(root: string, file: string, shape: Shape): boolean {
  return (
    relative(root, file).split(sep).join('/') === 'test/where.test.ts' &&
    WHERE_PATTERNS.includes(`${shape.number} ${shape.words}`)
  );
}

// `root` is the package root. The spec folder sits two levels above it.
function scan(root: string, directories: string[]): Violation[] {
  const violations: Violation[] = [];
  for (const dir of directories) {
    for (const file of listFiles(dir)) {
      const allowed = buildingsAllowedIn(root, file);
      const lines = readFileSync(file, 'utf8').split('\n');
      for (const [index, line] of lines.entries()) {
        for (const shape of shapesIn(line, file.endsWith('.md'))) {
          if (allowed.some((b) => isBuilding(shape, b))) continue;
          if (isAkronLayerName(root, file, shape)) continue;
          if (isSqlLimit(root, file, shape)) continue;
          if (isWherePattern(root, file, shape)) continue;
          violations.push({ file, text: `line ${index + 1}: ${shape.whole}` });
        }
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

function inTemp(run: (temp: string, plant: (rel: string, text: string) => string) => void): void {
  const temp = mkdtempSync(join(tmpdir(), 'privacy-'));
  try {
    run(temp, (rel, text) => {
      const full = join(temp, ...rel.split('/'));
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
      return full;
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

describe('address privacy scan', () => {
  it('finds no address other than the allowed ones in the package or the specs folder', () => {
    assertClean(scan(PACKAGE, [PACKAGE, SPECS_FOLDER]));
  });

  it('walks the files that hold the Row_Verdict and diagnostics types, with no new allowance', () => {
    const files = listFiles(PACKAGE).map((f) => relative(PACKAGE, f).split(sep).join('/'));
    for (const rel of ['src/confirm.ts', 'src/lookup.ts', 'src/index.ts', 'scripts/accuracy.ts']) {
      expect(files, rel).toContain(rel);
      expect(buildingsAllowedIn(PACKAGE, join(PACKAGE, ...rel.split('/'))), rel).toEqual([]);
    }
  });

  it('walks the Markdown files under .kiro/specs', () => {
    const markdown = listFiles(SPECS_FOLDER).filter((f) => f.endsWith('.md'));
    expect(markdown.some((f) => f.includes(`${sep}arcgis-cities${sep}`))).toBe(true);
    expect(markdown.some((f) => f.includes(`${sep}core-slice${sep}`))).toBe(true);
  });

  it('names a planted offending file in its failure', () => {
    inTemp((temp, plant) => {
      const planted = plant('planted.ts', `// ${plantedLine()}\n`);
      const violations = scan(temp, [temp]);
      expect(violations.map((v) => v.file)).toEqual([planted]);
      expect(() => assertClean(violations)).toThrow(planted);
    });
  });

  it('names a planted offending fixture, and still allows the two Detroit buildings at top level', () => {
    inTemp((temp, plant) => {
      const planted = plant(
        'test/fixtures/planted.json',
        JSON.stringify({ a: plantedLine(), b: '260 Broadway, New York', c: '2 Woodward Ave, Detroit' }),
      );
      const violations = scan(temp, [temp]);
      expect(violations.map((v) => v.file)).toEqual([planted]);
      expect(() => assertClean(violations)).toThrow(planted);
    });
  });

  it('allows a Detroit street only with its own house number', () => {
    inTemp((temp, plant) => {
      const planted = plant('swapped.ts', `// ${fc.sample(otherNumber, 1)[0]} Broadway\n`);
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });
});

describe('planted addresses', () => {
  // Every address is joined from parts here so this file holds no full address literal.
  const make = (...parts: string[]): string => `// ${parts.join(' ')}\n`;
  const building = (key: string): Building => BUILDINGS.find((b) => b.key === key) as Building;
  const own = (b: Building): string => make(b.number, ...b.words.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)));

  it('fails on a house on Denver\'s street in a denver fixture', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/denver/feed.json', make('10', 'W', 'Colfax', 'Ave'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on a longer street name that starts with the nys building\'s words', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/nys/feed.json', make('65', 'Niagara', 'Falls', 'Blvd'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on another street type in the denver folder', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/denver/feed.json', make('10', 'W', '14th', 'St'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on another street type in the dallas folder', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/dallas/feed.json', make('1500', 'Marilla', 'Ave'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on another street type in a top-level fixture file', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/feed.json', make('2', 'Woodward', 'Pl'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('allows a building followed by prose in a test source, but only at a word boundary', () => {
    inTemp((temp, plant) => {
      const ok = plant('test/a.test.ts', make('2', 'Woodward', 'Ave', 'gives', 'an', 'answer'));
      const sq = plant('test/b.test.ts', make('65', 'Niagara', 'Sq', 'gives', 'an', 'answer'));
      const bare = plant('test/c.test.ts', make('2', 'Woodward', 'gives', 'an', 'answer'));
      const joined = plant('test/d.test.ts', make('65', 'Niagara', 'Sqx', 'gives', 'an', 'answer'));
      const files = scan(temp, [temp]).map((v) => v.file);
      expect(files).not.toContain(ok);
      expect(files).not.toContain(sq);
      expect(files).toContain(bare);
      expect(files).toContain(joined);
    });
  });

  it('fails on a house on Akron\'s street in a test source', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/example.test.ts', make('166', 'S', 'Main', 'St'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('allows the two Broadway matches only in the one geocode fixture', () => {
    inTemp((temp, plant) => {
      const east = make('260', 'E', 'Broadway');
      const west = make('260', 'W', 'Broadway');
      const allowed = plant('test/fixtures/geocode-260-broadway.json', east + west);
      expect(scan(temp, [temp]).filter((v) => v.file === allowed)).toEqual([]);
      for (const rel of ['test/fixtures/geocode-other.json', 'test/fixtures/denver/feed.json', 'src/a.ts']) {
        for (const text of [east, west]) {
          const planted = plant(rel, text);
          expect(scan(temp, [temp]).filter((v) => v.file === planted).map((v) => v.file), rel).toEqual([planted]);
        }
      }
    });
  });

  it('fails on a numbered street in any file', () => {
    inTemp((temp, plant) => {
      for (const rel of ['src/a.ts', 'test/b.test.ts', 'test/fixtures/c.json', 'test/fixtures/dc/d.json', 'notes.md']) {
        const planted = plant(rel, make('1234', '5th', 'St', 'NW'));
        expect(scan(temp, [temp]).filter((v) => v.file === planted).map((v) => v.file), rel).toEqual([planted]);
      }
    });
  });

  it('fails on a different quadrant in the dc folder', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/dc/feed.json', make('2000', '14th', 'St', 'NE'));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on one city\'s building in another city\'s folder', () => {
    inTemp((temp, plant) => {
      const planted = plant('test/fixtures/akron/feed.json', own(building('denver')));
      expect(scan(temp, [temp]).map((v) => v.file)).toEqual([planted]);
    });
  });

  it('fails on any building in src', () => {
    inTemp((temp, plant) => {
      for (const [index, b] of BUILDINGS.entries()) {
        const planted = plant(`src/file${index}.ts`, own(b));
        expect(scan(temp, [temp]).filter((v) => v.file === planted).map((v) => v.file), `${b.key} ${b.number}`).toEqual([planted]);
      }
    });
  });

  it('passes each city\'s own building in its own folder', () => {
    inTemp((temp, plant) => {
      for (const [index, b] of BUILDINGS.entries()) {
        const rel = b.key === 'detroit' ? `test/fixtures/file${index}.json` : `test/fixtures/${b.key}/file${index}.json`;
        const planted = plant(rel, own(b));
        expect(scan(temp, [temp]).filter((v) => v.file === planted), `${b.key} ${b.number}`).toEqual([]);
      }
    });
  });

  it('passes the two demo addresses in a test source, scripts/buildings.ts and spec Markdown, and nowhere else', () => {
    inTemp((temp, plant) => {
      const root = join(temp, 'packages', 'sources');
      mkdirSync(root, { recursive: true });
      const spec = join(temp, '.kiro', 'specs', 'x');
      mkdirSync(spec, { recursive: true });
      expect(DEMO).toHaveLength(2);
      for (const [index, d] of DEMO.entries()) {
        const text = `// ${d.number} ${d.typedStreet}, ${d.tail}\n`;
        plant(`packages/sources/test/t${index}.test.ts`, text);
        plant('packages/sources/scripts/buildings.ts', text);
        writeFileSync(join(spec, `d${index}.md`), `${d.number} ${d.typedStreet}\n`);
      }
      expect(scan(root, [root, join(temp, '.kiro', 'specs')])).toEqual([]);
      for (const [index, d] of DEMO.entries()) {
        for (const rel of [
          `src/a${index}.ts`,
          `scripts/other${index}.ts`,
          `test/fixtures/f${index}.json`,
          `test/fixtures/detroit/f${index}.json`,
          `test/fixtures/denver/f${index}.json`,
          `notes${index}.md`,
        ]) {
          const planted = plant(rel, make(d.number, d.typedStreet));
          expect(scan(temp, [temp]).filter((v) => v.file === planted).map((v) => v.file), rel).toEqual([planted]);
        }
      }
    });
  });

  it('allows the wrong forms of two buildings in spec Markdown only', () => {
    inTemp((temp, plant) => {
      const forms = SPEC_TYPED_VARIANTS.map((v) => make(v.number, ...v.words.split(' ')));
      const spec = join(temp, '.kiro', 'specs', 'x');
      mkdirSync(spec, { recursive: true });
      const root = join(temp, 'packages', 'sources');
      mkdirSync(root, { recursive: true });
      for (const [index, form] of forms.entries()) writeFileSync(join(spec, `v${index}.md`), form);
      expect(scan(root, [join(temp, '.kiro', 'specs')])).toEqual([]);
      for (const [index, form] of forms.entries()) {
        for (const rel of [`packages/sources/test/v${index}.test.ts`, `packages/sources/test/fixtures/v${index}.json`, `packages/sources/src/v${index}.ts`]) {
          const planted = plant(rel, form);
          expect(scan(root, [root]).filter((v) => v.file === planted).map((v) => v.file), rel).toEqual([planted]);
        }
      }
    });
  });

  it('passes any building in a test source and in spec Markdown', () => {
    inTemp((temp, plant) => {
      const root = join(temp, 'packages', 'sources');
      mkdirSync(root, { recursive: true });
      const spec = join(temp, '.kiro', 'specs', 'x');
      mkdirSync(spec, { recursive: true });
      for (const [index, b] of BUILDINGS.entries()) {
        plant(`packages/sources/test/t${index}.test.ts`, own(b));
        writeFileSync(join(spec, `d${index}.md`), `${b.number} ${b.words}\n`);
      }
      expect(scan(root, [root, join(temp, '.kiro', 'specs')])).toEqual([]);
    });
  });
});

describe('numbered streets and the Akron title', () => {
  it('sees a street whose first word is an ordinal, in any case', () => {
    const lower = ['1234', '5th', 'st', 'nw'].join(' ');
    const upper = ['2000', '14TH', 'ST', 'NW'].join(' ');
    expect(shapesIn(lower.replace('st nw', 'St NW')).map((s) => s.whole)).toEqual([lower]);
    expect(shapesIn(upper).map((s) => s.whole)).toEqual([upper.toLowerCase()]);
  });

  it('allows a four-digit year before "Ohio EPA" only in the Akron layer file', () => {
    const shape = { number: '2024', words: 'ohio epa service line inventory', whole: '' };
    const layer = join(PACKAGE, 'test', 'fixtures', 'akron', 'layer.json');
    expect(isAkronLayerName(PACKAGE, layer, shape)).toBe(true);
    expect(isAkronLayerName(PACKAGE, join(PACKAGE, 'test', 'fixtures', 'akron', 'feed.json'), shape)).toBe(false);
    expect(isAkronLayerName(PACKAGE, layer, { ...shape, number: '24' })).toBe(false);
    expect(isAkronLayerName(PACKAGE, layer, { ...shape, words: 'ohio avenue' })).toBe(false);
  });

  it('keeps the 1=1 rule', () => {
    expect(shapesIn("WHERE 1=1 AND Name = 'x'")).toEqual([]);
  });
});
describe('recorded fixtures', () => {
  // Each city folder under fixtures has its own manifest, so only top-level files belong here.
  const names = readdirSync(FIXTURES).filter(
    (n) => n !== 'manifest.json' && !statSync(join(FIXTURES, n)).isDirectory(),
  );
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
