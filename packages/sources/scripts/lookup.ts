import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lookup } from '../src/index.js';
import type { Deps } from '../src/types.js';
import type { Io } from './census.js';
import { resolveSource } from './resolveSource.js';
import { detroitSpec } from '../src/specs.js';

const USAGE = 'usage: npm run lookup -w @aavi/sources -- [<source>] "<address>"';

// The typed address is never echoed, not even in an error. The failure line is a fixed word.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  const address = argv.length === 1 ? argv[0] : argv.length === 2 ? argv[1] : undefined;
  if (address === undefined || address.trim() === '') {
    io.err(USAGE);
    return 2;
  }
  const spec = resolveSource(argv.length === 2 ? argv[0] : detroitSpec.key);
  if (spec === 'unknown-source') {
    io.err('error: unknown-source');
    return 1;
  }

  try {
    const result = await lookup(spec, address, deps);
    io.out(JSON.stringify(result, null, 2));
    return 0;
  } catch {
    io.err('error: unexpected');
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
