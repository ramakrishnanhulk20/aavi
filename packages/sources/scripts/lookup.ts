import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { detroitSpec, lookup } from '../src/index.js';
import type { Deps } from '../src/types.js';
import type { Io } from './census.js';

const USAGE = 'usage: npm run lookup -w @aavi/sources -- "<address>"';

// The typed address is never echoed, not even in an error. The failure line is a fixed word.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  const address = argv[0];
  if (argv.length !== 1 || address === undefined || address.trim() === '') {
    io.err(USAGE);
    return 2;
  }

  try {
    const result = await lookup(detroitSpec, address, deps);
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
  });
}
