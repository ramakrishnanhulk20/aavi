import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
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
import { resolveSource } from './resolveSource.js';
import type { Deps, SourceSpec } from '../src/types.js';

interface Building {
  number: string;
  typedStreet: string;
  word: string;
  tail: string;
}

// One public or commercial building per city. The number and the street are kept apart
// and joined at run time, so this file holds no full address. Detroit has no entry on
// purpose: its fixtures are never rewritten.
const BUILDINGS: Readonly<Record<string, Building>> = {
  denver: { number: '10', typedStreet: 'W 14th Ave Pkwy', word: '14TH', tail: 'Denver, CO 80204' },
  philadelphia: {
    number: '1400',
    typedStreet: 'John F Kennedy Blvd',
    word: 'JOHN',
    tail: 'Philadelphia, PA 19107',
  },
  dallas: { number: '1500', typedStreet: 'Marilla St', word: 'MARILLA', tail: 'Dallas, TX 75201' },
  stlouis: { number: '1200', typedStreet: 'Market St', word: 'MARKET', tail: 'St. Louis, MO 63103' },
  dc: { number: '2000', typedStreet: '14th St NW', word: '14TH', tail: 'Washington, DC 20009' },
  akron: { number: '166', typedStreet: 'S High St', word: 'HIGH', tail: 'Akron, OH 44308' },
  nys: { number: '65', typedStreet: 'Niagara Sq', word: 'NIAGARA', tail: 'Buffalo, NY 14202' },
  pittsburgh: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
};

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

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
): Promise<Recorded[]> {
  const transport = recordingTransport(real);
  const calls: Deps = appToken === undefined ? { fetch: transport.fetch } : { fetch: transport.fetch, appToken };
  const passes = addressCheck(spec.key);
  const out: Recorded[] = [];

  const geo = await geocode(`${building.number} ${building.typedStreet}, ${building.tail}`, calls);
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

// Records one city into outDir. A key with no building, including detroit, makes no call and writes nothing.
export async function recordFixtures(
  key: string,
  transport: typeof fetch,
  outDir: string,
  now: () => Date = () => new Date(),
  appToken?: string,
): Promise<RecordResult> {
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

// Prints only file names and failure kinds, never an address, URL or message.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}, outRoot?: string): Promise<number> {
  const key = argv[0];
  if (argv.length !== 1 || key === undefined) {
    io.err('usage: record-fixtures <source>');
    return 2;
  }
  const root = outRoot ?? fileURLToPath(new URL('../../test/fixtures/', import.meta.url));
  // The key is a table key before it becomes a path part, so it cannot add a segment.
  const result = Object.hasOwn(BUILDINGS, key)
    ? await recordFixtures(key, deps.fetch ?? globalThis.fetch, join(root, key), deps.now, deps.appToken)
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
