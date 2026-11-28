// Does not cover the nine pinned cities, the demo buildings, the Markdown spec folder or any other
// allowance in test/helpers/privacyScan.ts. It covers only a city outside the nine: where its own
// building is allowed and where the scan reports it. Buildings are generated from parts.
// Property 17. Validates: Requirements 9.3, 9.4.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { KNOWN_NINE_KEYS, scan, type CityBuilding } from './helpers/privacyScan.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const cityKey = fc.stringMatching(/^[a-z]{4,10}$/).filter((key) => !KNOWN_NINE_KEYS.includes(key));
const fileName = fc.stringMatching(/^[a-z]{3,8}$/);

const building = fc
  .tuple(
    fc.integer({ min: 100, max: 99999 }),
    fc.stringMatching(/^[A-Z][a-z]{4,9}$/),
    fc.constantFrom('St', 'Ave', 'Rd', 'Blvd', 'Ln'),
  )
  .map(([number, name, type]) => ({ number: String(number), typedStreet: `${name} ${type}` }));

const twoCities = fc
  .tuple(cityKey, cityKey, building, building)
  .filter(([a, b, one, two]) => a !== b && one.typedStreet.toLowerCase() !== two.typedStreet.toLowerCase())
  .map(([a, b, one, two]): [CityBuilding, CityBuilding] => [
    { key: a, ...one },
    { key: b, ...two },
  ]);

const lineOf = (city: CityBuilding): string => `${city.number} ${city.typedStreet}\n`;

function inTemp(run: (plant: (rel: string, text: string) => string, root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'privacy-own-'));
  try {
    run((rel, text) => {
      const full = join(root, ...rel.split('/'));
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
      return full;
    }, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const flagged = (root: string, cities: CityBuilding[]): string[] =>
  scan(root, [root], cities).map((v) => v.file);

describe('Property 17: a city\'s own building is allowed only in its own spec and its own fixtures', () => {
  it('allows the building in its own spec file and its own fixture folder', () => {
    fc.assert(
      fc.property(twoCities, fileName, ([own, other], name) => {
        inTemp((plant, root) => {
          plant(`sources/${own.key}.json`, lineOf(own));
          plant(`test/fixtures/${own.key}/${name}.json`, lineOf(own));
          if (flagged(root, [own, other]).length !== 0) throw new Error('own location was flagged');
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('names the file for every other location', () => {
    const elsewhere = (own: CityBuilding, other: CityBuilding, name: string): string[] => [
      `sources/${other.key}.json`,
      `test/fixtures/${other.key}/${name}.json`,
      `test/fixtures/${KNOWN_NINE_KEYS[0]}/${name}.json`,
      `test/fixtures/${name}.json`,
      `src/${name}.ts`,
      `scripts/${name}.ts`,
      `test/${name}.test.ts`,
      `docs/${name}.md`,
      `test/fixtures/${own.key}x/${name}.json`,
    ];
    fc.assert(
      fc.property(twoCities, fileName, ([own, other], name) => {
        for (const rel of elsewhere(own, other, name)) {
          inTemp((plant, root) => {
            const planted = plant(rel, lineOf(own));
            const found = flagged(root, [own, other]);
            if (found.length !== 1 || found[0] !== planted) throw new Error(`not flagged: ${rel}`);
          });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
