import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveSource } from './resolveSource.js';
import { detroitSpec } from '../src/specs.js';
import { formatSummary, parseCount, runSample, SampleError } from '../src/sample.js';
import type { Deps } from '../src/types.js';
export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}
const USAGE = 'usage: npm run sample -w @aavi/sources -- [<source>] <count 1-100>';
// Prints only a failure kind. A message, stack or URL could carry a Feed address (C40).
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  const countText = argv.length === 1 ? argv[0] : argv.length === 2 ? argv[1] : undefined;
  const count = countText === undefined ? null : parseCount(countText);
  if (count === null) {
    io.err(USAGE);
    return 2;
  }
  const spec = resolveSource(argv.length === 2 ? argv[0] : detroitSpec.key);
  if (spec === 'unknown-source') {
    io.err('error: unknown-source');
    return 1;
  }
  try {
    const summary = await runSample(spec, count, deps);
    io.out(formatSummary(summary.selected, summary.counts, summary.medianMs, summary.unresolved));
    return 0;
  } catch (error) {
    io.err(`error: ${error instanceof SampleError ? error.kind : 'unexpected'}`);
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
