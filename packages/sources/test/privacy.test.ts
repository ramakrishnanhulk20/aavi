// Does not cover addresses written outside this repository, or text that is not a house number followed by street words.
// The scan also misses a lowercase address with no street-type word outside Markdown, such as "12 elm".
// The scan itself lives in test/helpers/privacyScan.ts. Requirement 9, and before it 14.3, 14.5, 14.6, 14.8.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO } from '../scripts/buildings.js';
import { specs } from '../src/index.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import {
  type Building,
  type CityBuilding,
  BUILDINGS,
  KNOWN_NINE_KEYS,
  PINNED_DEMO,
  PINNED_NINE,
  SPEC_TYPED_VARIANTS,
  assertClean,
  buildingsAllowedIn,
  isAkronLayerName,
  listFiles,
  pinnedMismatches,
  scan,
  shapesIn,
} from './helpers/privacyScan.js';

const PACKAGE = PACKAGE_FOLDER;
const SPECS_FOLDER = join(PACKAGE, '..', '..', '.kiro', 'specs');
const FIXTURES = join(PACKAGE, 'test', 'fixtures');

// Every registered spec, so a city added later is scanned without an edit here.
const REGISTERED = [...specs].map(([key, spec]) => [key, spec.testBuilding] as const);
const REGISTERED_CITIES: CityBuilding[] = REGISTERED.map(([key, b]) => ({
  key,
  number: b.number,
  typedStreet: b.typedStreet,
}));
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
    assertClean(scan(PACKAGE, [PACKAGE, SPECS_FOLDER], REGISTERED_CITIES));
  });

  it('holds every Known_Nine spec to its pinned building, naming a city that differs', () => {
    expect(pinnedMismatches(REGISTERED)).toEqual([]);
    const moved = REGISTERED.map(([key, b]) => [key, key === 'dc' ? { ...b, number: `${b.number}0` } : b] as const);
    const lines = pinnedMismatches(moved);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^dc: /);
    expect(pinnedMismatches(REGISTERED.filter(([key]) => key !== 'akron')).join('\n')).toMatch(/^akron: /);
  });

  it('keeps the proof command demo addresses equal to the pinned ones', () => {
    expect(DEMO.map((d) => [d.number, d.typedStreet, d.tail])).toEqual(
      PINNED_DEMO.map((d) => [d.number, d.typedStreet, d.tail]),
    );
    expect(KNOWN_NINE_KEYS).toHaveLength(Object.keys(PINNED_NINE).length);
  });

  it('lets a city outside the Known_Nine hold its own building only in its spec and its fixture folder', () => {
    const city: CityBuilding = { key: 'newtown', number: '77', typedStreet: 'Quill Ave' };
    const text = `// ${[city.number, city.typedStreet].join(' ')}\n`;
    inTemp((temp, plant) => {
      plant('sources/newtown.json', text);
      plant('test/fixtures/newtown/feed.json', text);
      expect(scan(temp, [temp], [city])).toEqual([]);
      for (const rel of ['sources/other.json', 'test/fixtures/other/feed.json', 'test/fixtures/feed.json', 'src/a.ts', 'scripts/a.ts', 'test/a.test.ts']) {
        const planted = plant(rel, text);
        expect(scan(temp, [temp], [city]).filter((v) => v.file === planted).map((v) => v.file), rel).toEqual([planted]);
      }
    });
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
