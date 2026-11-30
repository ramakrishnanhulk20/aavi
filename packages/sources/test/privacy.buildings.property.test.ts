// Does not cover the full allow list of test/helpers/privacyScan.ts, only one rule: a building from
// the BUILDINGS table is allowed in its own spec file, sources/<key>.json, and nowhere else, and a
// demo building is allowed in scripts/buildings.ts and nowhere else. This file keeps a small copy of
// the address shape. Locations are limited to ones the full scan also rejects.
// Every planted tree is built in its own new empty folder under one parent, deleted once at the end.
// Property 15. Validates: Requirements 9.3, 9.4, 11.10, 15.16.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { BUILDINGS, DEMO } from '../scripts/buildings.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { runFolders } from './helpers/runFolders.js';

const WORD = "(?:[A-Za-z][A-Za-z'.-]*|\\d+(?:[Ss][Tt]|[Nn][Dd]|[Rr][Dd]|[Tt][Hh])(?![A-Za-z]))";
const ADDRESS_SHAPE = new RegExp(`(?<![\\w./-])(\\d{1,6})(?:[A-Za-z]|\\/\\d+)?[ \\t]+(${WORD}(?:[ \\t]+${WORD})*)`, 'g');
const DEMO_HOME = 'scripts/buildings.ts';

// A city building is allowed only in its own spec file. A demo address is allowed only in scripts/buildings.ts.
const entries = [
  ...Object.entries(BUILDINGS),
  ...DEMO.map((d, i): [string, (typeof BUILDINGS)[string]] => [`demo${i}`, d]),
];
const demoKeys = new Set(DEMO.map((_, i) => `demo${i}`));
const homeOf = (key: string): string => (demoKeys.has(key) ? DEMO_HOME : `sources/${key}.json`);
const squash = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

// A planted building is an offender when its number and street match a table entry exactly
// and the file is not that entry's own home.
function offenders(root: string): string[] {
  const found: string[] = [];
  for (const file of listFiles(root)) {
    const rel = relative(root, file).split(sep).join('/');
    for (const m of readFileSync(file, 'utf8').matchAll(ADDRESS_SHAPE)) {
      const words = squash(m[2] ?? '');
      if (entries.some(([key, b]) => b.number === m[1] && words === squash(b.typedStreet) && rel !== homeOf(key))) {
        found.push(file);
        break;
      }
    }
  }
  return found;
}

const folders = runFolders('privacy-buildings-');

function inTemp(run: (temp: string, plant: (rel: string, text: string) => string) => void): void {
  const temp = folders.next();
  run(temp, (rel, text) => {
    const full = join(temp, ...rel.split('/'));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
    return full;
  });
}

const buildingIndex = fc.nat({ max: entries.length - 1 });
const fileName = fc.stringMatching(/^[a-z]{3,8}$/);

// Folders the full scan rejects every building in. A city folder is chosen apart, since it must be another city's.
const offendingFolders = ['src', 'scripts', 'apps/web', 'docs/security', 'packages/other', 'test/fixtures/unlisted'];
const offendingExtensions = ['ts', 'json', 'md', 'txt'];

describe('Property 15: the privacy scan finds a planted building anywhere outside its allowed home', () => {
  beforeAll(async () => {
    await folders.open();
  });
  afterAll(async () => {
    await folders.close();
  });

  it('flags a building planted in any other location', () => {
    fc.assert(
      fc.property(
        buildingIndex,
        fc.constantFrom(...offendingFolders),
        fileName,
        fc.constantFrom(...offendingExtensions),
        (index, folder, name, ext) => {
          const [, building] = entries[index] as [string, (typeof entries)[number][1]];
          inTemp((temp, plant) => {
            const planted = plant(`${folder}/${name}.${ext}`, `// ${[building.number, building.typedStreet].join(' ')}\n`);
            if (JSON.stringify(offenders(temp)) !== JSON.stringify([planted])) {
              throw new Error(`not flagged: ${folder}/${name}.${ext} for ${entries[index]?.[0]}`);
            }
          });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('flags a building planted in another city fixture folder', () => {
    fc.assert(
      fc.property(buildingIndex, fc.nat({ max: entries.length - 2 }), fileName, (index, shift, name) => {
        const [, building] = entries[index] as [string, (typeof entries)[number][1]];
        const otherKey = (entries[(index + 1 + shift) % entries.length] as [string, unknown])[0];
        inTemp((temp, plant) => {
          const planted = plant(`test/fixtures/${otherKey}/${name}.json`, `${[building.number, building.typedStreet].join(' ')}\n`);
          if (JSON.stringify(offenders(temp)) !== JSON.stringify([planted])) {
            throw new Error(`not flagged in ${otherKey}`);
          }
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('allows a building in its own home and flags it in another city spec file', () => {
    fc.assert(
      fc.property(buildingIndex, (index) => {
        const [key, building] = entries[index] as [string, (typeof entries)[number][1]];
        inTemp((temp, plant) => {
          const text = `// ${[building.number, building.typedStreet].join(' ')}\n`;
          plant(homeOf(key), text);
          if (offenders(temp).length !== 0) throw new Error('allowed home was flagged');
          const other = plant('sources/zzother.json', text);
          if (JSON.stringify(offenders(temp)) !== JSON.stringify([other])) throw new Error('another spec file was not flagged');
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
