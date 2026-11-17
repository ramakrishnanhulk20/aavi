import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiUpper, splitMatched } from '../src/address.js';
import { queryCandidates, queryCount, queryGroupedCounts } from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import { detroitSpec } from '../src/index.js';
import { buildCandidateWhere } from '../src/where.js';
import type { Deps } from '../src/types.js';

// The only two addresses this recorder may ask about. Both are public buildings.
const WOODWARD_QUERY = '2 Woodward Ave, Detroit, MI 48226';
const BROADWAY_QUERY = '260 Broadway, New York, NY 10007';

// Every address that may be written to a file must begin with one of these, so a
// change in the live Feed cannot put a family home into a fixture. The parts are kept
// apart and joined at run time, so this file holds no house number next to a street word.
const WOODWARD_NUMBER = '2';
const WOODWARD_STREET = 'WOODWARD';
const BROADWAY_NUMBER = '260';
const BROADWAY_STREET = 'BROADWAY';
const WOODWARD_PREFIX = `${WOODWARD_NUMBER} ${WOODWARD_STREET}`;
// The Geocoder also returns a one-letter direction between the number and the street for
// the second query. Those replies are kept as recorded, but any other street still aborts.
const BROADWAY_ADDRESS = new RegExp(`^${BROADWAY_NUMBER} (?:[A-Z] )?${BROADWAY_STREET}$`);

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

class Abort extends Error {
  constructor(readonly kind: string) {
    super(kind);
  }
}

// The prefix must end at a word edge, so a longer street name that starts with the same letters does not pass.
function startsWithPrefix(address: string, prefix: string): boolean {
  const text = asciiUpper(address);
  if (!text.startsWith(prefix)) return false;
  const next = text.charAt(prefix.length);
  return next === '' || !/[A-Z0-9]/.test(next);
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

// Everything is held in memory until every check has passed, then written in one go.
async function collect(deps: Deps): Promise<Recorded[]> {
  const spec = detroitSpec;
  const transport = recordingTransport(deps.fetch ?? globalThis.fetch);
  const calls: Deps = { fetch: transport.fetch };
  const out: Recorded[] = [];

  const woodward = await geocode(WOODWARD_QUERY, calls);
  if (!woodward.ok) throw new Abort(woodward.reason);
  const woodwardText = transport.take();
  const match = woodward.matches[0];
  if (woodward.matches.length !== 1 || match === undefined) throw new Abort('woodward-match-count');
  if (!startsWithPrefix(match.matchedAddress, WOODWARD_PREFIX)) throw new Abort('woodward-address');
  const home = splitMatched(match);
  if (home === null) throw new Abort('woodward-components');
  out.push({ name: 'geocode-2-woodward.json', text: woodwardText });

  const where = buildCandidateWhere(spec, home);
  if (where === null) throw new Abort('woodward-where');
  const feed = await queryCandidates(spec, where, calls);
  if (feed.kind !== 'rows') throw new Abort(feed.kind === 'failed' ? feed.reason : feed.kind);
  const feedText = transport.take();
  if (feed.rows.length === 0) throw new Abort('no-candidates');

  const candidateAddresses: string[] = [];
  for (const row of feed.rows) {
    const address = row[spec.addressField];
    // The Feed reply is written only if every candidate is a Woodward row.
    if (typeof address !== 'string' || !startsWithPrefix(address, WOODWARD_PREFIX)) {
      throw new Abort('candidate-not-woodward');
    }
    candidateAddresses.push(address);
  }
  out.push({ name: 'feed-candidates-2-woodward.json', text: feedText });

  for (const [index, address] of candidateAddresses.entries()) {
    const reply = await geocode(`${address}, ${spec.locality.city}, ${spec.locality.state} ${home.zip}`, calls);
    if (!reply.ok) throw new Abort(reply.reason);
    const text = transport.take();
    for (const candidate of reply.matches) {
      if (!startsWithPrefix(candidate.matchedAddress, WOODWARD_PREFIX)) throw new Abort('candidate-geocode-not-woodward');
    }
    out.push({ name: `geocode-candidate-${index + 1}-2-woodward.json`, text });
  }

  const broadway = await geocode(BROADWAY_QUERY, calls);
  if (!broadway.ok) throw new Abort(broadway.reason);
  const broadwayText = transport.take();
  if (broadway.matches.length === 0) throw new Abort('broadway-no-match');
  // This is the more-than-one-address fixture, so a single match is a change in the live reply.
  if (broadway.matches.length < 2) throw new Abort('broadway-match-count');
  for (const candidate of broadway.matches) {
    if (!BROADWAY_ADDRESS.test(asciiUpper(candidate.matchedAddress.split(',')[0] ?? ''))) throw new Abort('broadway-address');
  }
  out.push({ name: 'geocode-260-broadway.json', text: broadwayText });

  const groups = await queryGroupedCounts(spec, calls);
  if (groups.kind !== 'groups') throw new Abort(groups.kind === 'failed' ? groups.reason : groups.kind);
  out.push({ name: 'feed-census.json', text: transport.take() });

  const count = await queryCount(spec, undefined, calls);
  if (count.kind !== 'count') throw new Abort(count.kind === 'failed' ? count.reason : count.kind);
  out.push({ name: 'feed-count.json', text: transport.take() });

  return out;
}

// Takes no address argument on purpose: the set of addresses is fixed in this file.
// Prints only file names and failure kinds, never an address, URL or message.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}, outDir?: string): Promise<number> {
  if (argv.length > 0) {
    io.err('usage: record-fixtures takes no arguments');
    return 2;
  }
  try {
    const recorded = await collect(deps);
    const dir = outDir ?? fileURLToPath(new URL('../../test/fixtures/', import.meta.url));
    mkdirSync(dir, { recursive: true });
    for (const file of recorded) writeFileSync(join(dir, file.name), file.text, 'utf8');
    const manifest = { files: recorded.map((file) => file.name) };
    writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    for (const file of recorded) io.out(`wrote ${file.name}`);
    io.out('wrote manifest.json');
    return 0;
  } catch (error) {
    io.err(`error: ${error instanceof Abort ? error.kind : 'unexpected'}`);
    return 1;
  }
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
  process.exitCode = await main(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}
