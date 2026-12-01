import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiUpper, rowAddress, splitMatched } from '../src/address.js';
import { checkTown, checkZip, rowQuery } from '../src/confirm.js';
import {
  filterStyleFor,
  queryCandidates,
  queryCount,
  queryGroupedCounts,
  queryLayerEditDate,
  queryPartGroups,
} from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import { buildCandidateWhere } from '../src/where.js';
import { depsFromEnv } from './appToken.js';
import { BUILDINGS, buildingAddress } from './buildings.js';
import type { Building } from './buildings.js';
import { resolveSource } from './resolveSource.js';
import type { Deps, SourceSpec } from '../src/types.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

// Same pattern the generator enforces on file names, so a key can never add a path segment.
const KEY_PATTERN = /^[a-z][a-z0-9]{0,31}$/;

export type RecordResult = { ok: true; files: string[] } | { ok: false; kind: string };

class Abort extends Error {
  constructor(readonly kind: string) {
    super(kind);
  }
}

// The word must end at a word edge, so a longer street name with the same first letters fails.
// The Geocoder may put a one-letter direction between the number and the street.
// St. Louis writes two spaces after the house number, so runs of plain spaces are allowed. Tabs are not.
export function addressCheck(key: string): (address: string) => boolean {
  const building = Object.hasOwn(BUILDINGS, key) ? BUILDINGS[key] : undefined;
  if (building === undefined) return () => false;
  const pattern = new RegExp(`^${building.number} +(?:[NSEW] +)?${building.word}(?![A-Z0-9])`);
  return (address) => pattern.test(asciiUpper(address));
}

// Wraps the transport so the product's own functions run unchanged while the raw
// text of each successful reply is kept for the fixture file.
function recordingTransport(real: typeof fetch): { fetch: typeof fetch; take: () => string } {
  let latest: string | undefined;
  const wrapped = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const response = await real(input, init);
    if (response.status >= 200 && response.status <= 299) latest = await response.clone().text();
    return response;
  }) as typeof fetch;
  return {
    fetch: wrapped,
    take: () => {
      if (latest === undefined) throw new Abort('no-reply-text');
      const text = latest;
      latest = undefined;
      return text;
    },
  };
}

interface Recorded {
  name: string;
  text: string;
}

function failKind(outcome: { kind: string; reason?: string }): string {
  return outcome.kind === 'failed' && typeof outcome.reason === 'string' ? outcome.reason : outcome.kind;
}

// A Socrata view reply carries sample record text in its column summaries, which can include
// home addresses. The engine reads only rowsUpdatedAt, so only id, name and that date are kept.
const VIEW_KEEP = ['id', 'name', 'rowsUpdatedAt'] as const;

function reduceView(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Abort('bad-view');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Abort('bad-view');
  const kept: Record<string, unknown> = {};
  for (const name of VIEW_KEEP) {
    if (Object.hasOwn(body, name)) kept[name] = (body as Record<string, unknown>)[name];
  }
  return `${JSON.stringify(kept)}\n`;
}

// A CKAN resource_show reply wraps the resource in `result`. Only id, name and last_modified are
// kept, flat, because the rest of the reply is not needed to read the record date.
const RESOURCE_KEEP = ['id', 'name', 'last_modified'] as const;

function reduceResource(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Abort('bad-resource');
  }
  const result =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).result
      : undefined;
  if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new Abort('bad-resource');
  const kept: Record<string, unknown> = {};
  for (const name of RESOURCE_KEEP) {
    if (Object.hasOwn(result, name)) kept[name] = (result as Record<string, unknown>)[name];
  }
  return `${JSON.stringify(kept)}\n`;
}

// Everything is held in memory until every check has passed.
async function collect(
  spec: SourceSpec,
  building: Building,
  real: typeof fetch,
  appToken?: string,
  geocodeOnly = false,
): Promise<Recorded[]> {
  const transport = recordingTransport(real);
  const calls: Deps = appToken === undefined ? { fetch: transport.fetch } : { fetch: transport.fetch, appToken };
  const passes = addressCheck(spec.key);
  const out: Recorded[] = [];

  const geo = await geocode(buildingAddress(building), calls);
  if (!geo.ok) throw new Abort(geo.reason);
  const geoText = transport.take();
  const match = geo.matches[0];
  if (geo.matches.length !== 1 || match === undefined) throw new Abort('building-match-count');
  if (!passes(match.matchedAddress)) throw new Abort('building-address');
  const home = splitMatched(match);
  if (home === null) throw new Abort('building-components');
  out.push({ name: 'geocode.json', text: geoText });

  const where = buildCandidateWhere(spec, home, filterStyleFor(spec));
  if (where === null) throw new Abort('building-where');
  const feed = await queryCandidates(spec, where, calls);
  if (feed.kind !== 'rows') throw new Abort(failKind(feed));
  const feedText = transport.take();
  if (feed.rows.length === 0) throw new Abort('no-candidates');

  for (const row of feed.rows) {
    const address = rowAddress(spec, row);
    if (address === null || !passes(address)) throw new Abort('candidate-not-building');
  }
  out.push({ name: 'feed-candidates.json', text: feedText });

  // Same rule as the lookup: rows of another town or with no usable address are not sent to the Geocoder.
  let n = 0;
  for (const row of feed.rows) {
    const town = checkTown(spec, row, home.town);
    const zip = checkZip(spec, row, home.zip);
    if (town === 'differs' || town === 'unusable' || zip === 'differs' || zip === 'unusable') continue;
    const address = rowAddress(spec, row);
    if (address === null) continue;
    const reply = await geocode(rowQuery(spec, address, home.zip), calls);
    if (!reply.ok) throw new Abort(reply.reason);
    const text = transport.take();
    for (const candidate of reply.matches) {
      if (!passes(candidate.matchedAddress)) throw new Abort('candidate-geocode-not-building');
    }
    n += 1;
    out.push({ name: `geocode-candidate-${n}.json`, text });
  }

  // The feed is read live only to learn which candidates to geocode. Its reply is not kept in this mode.
  if (geocodeOnly) return out.filter((file) => file.name !== 'feed-candidates.json');

  if (spec.wholeLine !== undefined) {
    const groups = await queryGroupedCounts(spec, calls);
    if (groups.kind !== 'groups') throw new Abort(failKind(groups));
  } else {
    const groups = await queryPartGroups(spec, calls);
    if (groups.kind !== 'groups') throw new Abort(failKind(groups));
  }
  out.push({ name: 'feed-census.json', text: transport.take() });

  const count = await queryCount(spec, undefined, calls);
  if (count.kind !== 'count') throw new Abort(failKind(count));
  out.push({ name: 'feed-count.json', text: transport.take() });

  if (spec.asOf.kind === 'layer-edit') {
    const layer = await queryLayerEditDate(spec, calls);
    if (layer.kind !== 'value') throw new Abort(failKind(layer));
    const text = transport.take();
    const reduced =
      spec.dialect === 'socrata' ? reduceView(text) : spec.dialect === 'ckan' ? reduceResource(text) : text;
    out.push({ name: 'layer.json', text: reduced });
  }

  return out;
}

// Records one city into outDir. Detroit is refused by name because its fixtures are never rewritten,
// even though the shared table holds a detroit building. A key with no building makes no call and writes nothing.
export async function recordFixtures(
  key: string,
  transport: typeof fetch,
  outDir: string,
  now: () => Date = () => new Date(),
  appToken?: string,
): Promise<RecordResult> {
  if (key === 'detroit' || !KEY_PATTERN.test(key)) return { ok: false, kind: 'unknown-source' };
  const spec = resolveSource(key);
  if (spec === 'unknown-source' || !Object.hasOwn(BUILDINGS, key)) return { ok: false, kind: 'unknown-source' };
  const building = BUILDINGS[key];
  if (building === undefined) return { ok: false, kind: 'unknown-source' };
  try {
    const recorded = await collect(spec, building, transport, appToken);
    mkdirSync(outDir, { recursive: true });
    for (const file of recorded) writeFileSync(join(outDir, file.name), file.text, 'utf8');
    const names = recorded.map((file) => file.name);
    const manifest = {
      key: spec.key,
      source: spec.name,
      recorded: now().toISOString().slice(0, 10),
      files: names,
    };
    writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    return { ok: true, files: [...names, 'manifest.json'] };
  } catch (error) {
    return { ok: false, kind: error instanceof Abort ? error.kind : 'unexpected' };
  }
}

function detroitName(name: string): string | null {
  if (name === 'geocode.json') return 'geocode-2-woodward.json';
  const m = /^geocode-candidate-(\d+)\.json$/.exec(name);
  return m === null ? null : `geocode-candidate-${m[1]}-2-woodward.json`;
}

// Re-records only geocode.json and geocode-candidate-*.json for one key, into <fixturesDir>/<key>.
// Detroit is allowed here and nowhere else. Every check runs before the first request, and the
// files are written only after every reply has passed, so a failure leaves the folder untouched.
export async function recordGeocodeOnly(
  key: string,
  transport: typeof fetch,
  fixturesDir: string,
  appToken?: string,
): Promise<RecordResult> {
  if (!KEY_PATTERN.test(key) || !Object.hasOwn(BUILDINGS, key)) return { ok: false, kind: 'unknown-source' };
  const spec = resolveSource(key);
  const building = BUILDINGS[key];
  if (spec === 'unknown-source' || building === undefined) return { ok: false, kind: 'unknown-source' };
  try {
    const recorded = await collect(spec, building, transport, appToken, true);
    if (key === 'detroit') {
      // Detroit's fixtures sit flat in the fixtures root, under their own names. A recorded file with
      // no existing target is refused before any write, so nothing new is ever created. Existing
      // candidate files beyond the recorded ones are left as they are.
      const targets = recorded.map((file) => ({
        file,
        name: detroitName(file.name),
      }));
      for (const target of targets) {
        if (target.name === null || !existsSync(join(fixturesDir, target.name))) {
          return { ok: false, kind: 'detroit-fixture-missing' };
        }
      }
      const names: string[] = [];
      for (const target of targets) {
        if (target.name === null) continue;
        writeFileSync(join(fixturesDir, target.name), target.file.text, 'utf8');
        names.push(target.name);
      }
      return { ok: true, files: names };
    }
    const outDir = join(fixturesDir, key);
    mkdirSync(outDir, { recursive: true });
    for (const file of recorded) writeFileSync(join(outDir, file.name), file.text, 'utf8');
    return { ok: true, files: recorded.map((file) => file.name) };
  } catch (error) {
    return { ok: false, kind: error instanceof Abort ? error.kind : 'unexpected' };
  }
}

// Prints only file names and failure kinds, never an address, URL or message.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}, outRoot?: string): Promise<number> {
  const options = argv.filter((arg) => arg.startsWith('-'));
  const words = argv.filter((arg) => !arg.startsWith('-'));
  const key = words[0];
  if (words.length !== 1 || key === undefined || options.length > 1) {
    io.err('usage: record-fixtures <source> [--geocode-only]');
    return 2;
  }
  if (options.length === 1 && options[0] !== '--geocode-only') {
    io.err('error: unknown-option');
    return 2;
  }
  const geocodeOnly = options.length === 1;
  const root = outRoot ?? fileURLToPath(new URL('../../test/fixtures/', import.meta.url));
  const transport = deps.fetch ?? globalThis.fetch;
  // The key is a table key before it becomes a path part, so it cannot add a segment.
  const known = KEY_PATTERN.test(key) && Object.hasOwn(BUILDINGS, key);
  const result = geocodeOnly
    ? await recordGeocodeOnly(key, transport, root, deps.appToken)
    : known && key !== 'detroit'
      ? await recordFixtures(key, transport, join(root, key), deps.now, deps.appToken)
      : ({ ok: false, kind: 'unknown-source' } as const);
  if (!result.ok) {
    io.err(`error: ${result.kind}`);
    return 1;
  }
  for (const name of result.files) io.out(`wrote ${name}`);
  return 0;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = await main(
    process.argv.slice(2),
    {
      out: (line) => console.log(line),
      err: (line) => console.error(line),
    },
    depsFromEnv(process.env),
  );
}
