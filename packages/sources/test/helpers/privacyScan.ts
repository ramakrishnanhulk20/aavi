// Does not cover addresses written outside this repository, or text that is not a house number followed by street words.
// The scan also misses a lowercase address with no street-type word outside Markdown, such as "12 elm".
// Requirement 9, and before it 14.3, 14.5, 14.6, 14.8.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// A street word is letters, or an ordinal such as 5th or 14TH, so numbered streets are seen.
const WORD = "(?:[A-Za-z][A-Za-z'.-]*|\\d+(?:[Ss][Tt]|[Nn][Dd]|[Rr][Dd]|[Tt][Hh])(?![A-Za-z]))";
// House number, optional letter or fraction, then street words on the same line.
const ADDRESS_SHAPE = new RegExp(`(?<![\\w./-])(\\d{1,6})(?:[A-Za-z]|\\/\\d+)?[ \\t]+(${WORD}(?:[ \\t]+${WORD})*)`, 'g');

export interface Building {
  key: string;
  number: string;
  words: string;
}

export interface TestBuilding {
  number: string;
  typedStreet: string;
  word: string;
  tail: string;
}

// A building of a city that is not in the Known_Nine, as its own spec file states it.
export interface CityBuilding {
  key: string;
  number: string;
  typedStreet: string;
}

// The value each Known_Nine spec must carry in its testBuilding field. Written here and never read
// from a spec or a fixture, so a changed spec cannot move the scan with it.
export const PINNED_NINE: Readonly<Record<string, Readonly<TestBuilding>>> = Object.freeze({
  detroit: { number: '2', typedStreet: 'Woodward Ave', word: 'WOODWARD', tail: 'Detroit, MI 48226' },
  denver: { number: '10', typedStreet: 'W 14th Ave Pkwy', word: '14TH', tail: 'Denver, CO 80204' },
  philadelphia: { number: '1400', typedStreet: 'John F Kennedy Blvd', word: 'JOHN', tail: 'Philadelphia, PA 19107' },
  dallas: { number: '1500', typedStreet: 'Marilla St', word: 'MARILLA', tail: 'Dallas, TX 75201' },
  stlouis: { number: '1200', typedStreet: 'Market St', word: 'MARKET', tail: 'St. Louis, MO 63103' },
  dc: { number: '2000', typedStreet: '14th St NW', word: '14TH', tail: 'Washington, DC 20009' },
  akron: { number: '166', typedStreet: 'S High St', word: 'HIGH', tail: 'Akron, OH 44308' },
  nys: { number: '65', typedStreet: 'Niagara Sq', word: 'NIAGARA', tail: 'Buffalo, NY 14202' },
  pittsburgh: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
});

export const KNOWN_NINE_KEYS: readonly string[] = Object.freeze(Object.keys(PINNED_NINE));

// The two demo addresses of the proof command, written here and not read from scripts/buildings.ts.
export const PINNED_DEMO: readonly Readonly<{ number: string; typedStreet: string; tail: string }>[] = Object.freeze([
  { number: '10062', typedStreet: 'Yosemite St', tail: 'Detroit, MI 48204' },
  { number: '13651', typedStreet: 'E McNichols Rd', tail: 'Detroit, MI 48205' },
]);

const BUILDING_FIELDS = ['number', 'typedStreet', 'word', 'tail'] as const;

// One line per Known_Nine city whose spec is missing or differs from the pinned value. A line names
// the city and the fields, never the values, so a wrong value is not copied into a log.
export function pinnedMismatches(
  buildings: Iterable<readonly [string, Readonly<TestBuilding>]>,
): string[] {
  const given = new Map(buildings);
  const lines: string[] = [];
  for (const key of KNOWN_NINE_KEYS) {
    const pinned = PINNED_NINE[key] as Readonly<TestBuilding>;
    const actual = given.get(key);
    if (actual === undefined) {
      lines.push(`${key}: no spec found for a pinned city`);
      continue;
    }
    const wrong = BUILDING_FIELDS.filter((field) => actual[field] !== pinned[field]);
    if (wrong.length > 0) lines.push(`${key}: testBuilding differs from the pinned value in ${wrong.join(', ')}`);
  }
  return lines;
}

// The only public buildings the repo may name. Detroit has no folder: its two buildings
// are the top-level fixture files.
export const BUILDINGS: Building[] = [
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

export function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// Allowed wherever the nine buildings are allowed except the fixtures, which hold public buildings
// only, and nowhere else.
export const DEMO_ADDRESSES: Building[] = PINNED_DEMO.map((d) => ({
  key: 'demo',
  number: d.number,
  words: squash(d.typedStreet),
}));

// The Census geocoder's own two matches for the public "260 Broadway, New York" query. They are
// the more-than-one-address fixture, hold no record and no class, and are allowed in that one file.
export const BROADWAY_MATCHES_FILE = 'test/fixtures/geocode-260-broadway.json';
export const BROADWAY_MATCHES: Building[] = [
  { key: 'detroit', number: '260', words: 'e broadway' },
  { key: 'detroit', number: '260', words: 'w broadway' },
];

// Wrong forms of two public buildings that the address-match spec quotes to show how the Geocoder
// corrects them (a stray direction, a wrong street type). They are allowed in spec Markdown only,
// never in a fixture, a script or a test source. Joined from parts so this file holds no literal.
export const SPEC_TYPED_VARIANTS: Building[] = [
  { key: 'dallas', number: '1500', words: ['n', 'marilla', 'st'].join(' ') },
  { key: 'stlouis', number: '1200', words: ['market', 'ave'].join(' ') },
];

const SCANNED_EXTENSIONS = new Set(['.ts', '.js', '.json', '.md', '.txt']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.git', '.vitest']);

export interface Violation {
  file: string;
  text: string;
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

export interface Shape {
  number: string;
  words: string;
  whole: string;
}

export function shapesIn(text: string, prose = false): Shape[] {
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

export function listFiles(dir: string): string[] {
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
export function isBuilding(shape: Shape, building: Building): boolean {
  if (shape.number !== building.number) return false;
  if (shape.words === building.words) return true;
  const last = building.words.slice(building.words.lastIndexOf(' ') + 1);
  return FORM_ENDINGS.has(last) && shape.words.startsWith(`${building.words} `);
}

// The cities that own their files: every spec outside the Known_Nine. A city in the Known_Nine
// never gets this allowance, so a spec cannot widen its own pinned building.
function ownedBy(cities: readonly CityBuilding[]): Map<string, Building> {
  const owned = new Map<string, Building>();
  for (const city of cities) {
    if (KNOWN_NINE_KEYS.includes(city.key)) continue;
    owned.set(city.key, { key: city.key, number: city.number, words: squash(city.typedStreet) });
  }
  return owned;
}

// Which buildings a file may hold. A nine-city folder holds its own. Top-level fixture files hold
// Detroit's two. Test sources, scripts/buildings.ts and spec Markdown may hold any of the nine.
// A city outside the nine holds its own building in sources/<key>.json and under test/fixtures/<key>/.
// Every other file holds none.
export function buildingsAllowedIn(root: string, file: string, cities: readonly CityBuilding[] = []): Building[] {
  const parts = relative(root, file).split(sep);
  const owned = ownedBy(cities);
  if (parts.join('/') === BROADWAY_MATCHES_FILE) {
    return [...BUILDINGS.filter((b) => b.key === 'detroit'), ...BROADWAY_MATCHES];
  }
  if (parts[0] === 'test' && parts[1] === 'fixtures') {
    if (parts.length === 3) return BUILDINGS.filter((b) => b.key === 'detroit');
    const own = owned.get(parts[2] ?? '');
    if (own !== undefined) return [own];
    return BUILDINGS.filter((b) => b.key === parts[2]);
  }
  if (parts.length === 2 && parts[0] === 'sources' && parts[1]?.endsWith('.json')) {
    const own = owned.get((parts[1] as string).slice(0, -'.json'.length));
    return own === undefined ? [] : [own];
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
export function isAkronLayerName(root: string, file: string, shape: Shape): boolean {
  return (
    relative(root, file).split(sep).join('/') === 'test/fixtures/akron/layer.json' &&
    /^\d{4}$/.test(shape.number) &&
    /^ohio epa(?: |$)/.test(shape.words)
  );
}

// SQL text in test sources reads "<id> LIMIT 1", which has an address shape. Only the bare keyword counts.
export function isSqlLimit(root: string, file: string, shape: Shape): boolean {
  return relative(root, file).split(sep)[0] === 'test' && file.endsWith('.ts') && shape.words === 'limit';
}

// where.test.ts checks LIKE patterns built from a house number and a street prefix cut at the
// street name. They are query strings, not records, and the numbers are not the buildings' own.
// The allowance is that one file and two number and street pairs, joined here so this file
// holds no address literal.
const WHERE_PATTERNS = [['1', 'broadway'], ['65', 'niagara']].map((pair) => pair.join(' '));

export function isWherePattern(root: string, file: string, shape: Shape): boolean {
  return (
    relative(root, file).split(sep).join('/') === 'test/where.test.ts' &&
    WHERE_PATTERNS.includes(`${shape.number} ${shape.words}`)
  );
}

// `root` is the package root. The spec folder sits two levels above it. `cities` lists the specs
// outside the Known_Nine, so each owns its building in its own files.
export function scan(root: string, directories: string[], cities: readonly CityBuilding[] = []): Violation[] {
  const violations: Violation[] = [];
  for (const dir of directories) {
    for (const file of listFiles(dir)) {
      const allowed = buildingsAllowedIn(root, file, cities);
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

export function assertClean(violations: Violation[]): void {
  if (violations.length === 0) return;
  throw new Error(
    `address-shaped text found:\n${violations.map((v) => `${v.file}: ${v.text}`).join('\n')}`,
  );
}
