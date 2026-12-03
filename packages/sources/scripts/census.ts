import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { census } from '../src/index.js';
import { resolveSource } from './resolveSource.js';
import { detroitSpec } from '../src/specs.js';
import { CensusError } from '../src/census.js';
import { queryCount } from '../src/feed.js';
import { printableJson } from './printable.js';
import type { Deps } from '../src/types.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

const USAGE = 'usage: npm run census -w @aavi/sources -- [<source>]';

// Prints only a failure kind. A message or URL could carry text from the Feed.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  if (argv.length > 1) {
    io.err(USAGE);
    return 2;
  }
  const spec = resolveSource(argv.length === 1 ? argv[0] : detroitSpec.key);
  if (spec === 'unknown-source') {
    io.err('error: unknown-source');
    return 1;
  }
  try {
    const result = await census(spec, deps);
    for (const line of printableJson(result)) io.out(line);

    const counted = await queryCount(spec, undefined, deps);
    if (counted.kind === 'failed') {
      io.err(`error: ${counted.reason}`);
      return 1;
    }
    if (counted.kind !== 'count') {
      io.err(`error: ${counted.kind === 'error' ? 'feed-error' : counted.kind}`);
      return 1;
    }

    if (counted.count !== result.total) {
      io.out(`returnCountOnly total ${counted.count} does not equal census total ${result.total}: MISMATCH`);
      return 1;
    }
    io.out('returnCountOnly total equals census total: yes');
    return 0;
  } catch (error) {
    io.err(`error: ${error instanceof CensusError ? error.kind : 'unexpected'}`);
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
  }, depsFromEnv(process.env));
}
