import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { missingFieldNames, queryFieldList, specFingerprint } from '../src/feed.js';
import { resolveSource } from './resolveSource.js';
import type { Deps } from '../src/types.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

const USAGE = 'usage: npm run fingerprint -w @aavi/sources -- <source>';

// Prints the hash and nothing else. A failure prints only a kind word, because a field name or value from the Feed is outside text.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  if (argv.length !== 1) {
    io.err(USAGE);
    return 2;
  }
  const spec = resolveSource(argv[0]);
  if (spec === 'unknown-source') {
    io.err('error: unknown-source');
    return 1;
  }
  try {
    const listed = await queryFieldList(spec, deps);
    if (listed.kind !== 'fields') {
      io.err(`error: ${listed.reason}`);
      return 1;
    }
    const live = specFingerprint(spec, listed.fields);
    if (live === 'fields-missing') {
      io.err('error: fields-missing');
      for (const name of missingFieldNames(spec, listed.fields)) io.err(`missing: ${name}`);
      return 1;
    }
    io.out(live);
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
