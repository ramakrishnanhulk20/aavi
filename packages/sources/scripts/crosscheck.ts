import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyRecord, detroitSpec, SEVERITY_ORDER } from '../src/index.js';
import { queryGroupedParts } from '../src/feed.js';
import type { Deps, SideResult, SourceSpec } from '../src/types.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type CrosscheckFailureKind =
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups';

export interface Summary {
  lines: string[];
  total: number;
  more: number;
  equal: number;
  less: number;
}

const MAX_GROUPS = 1000;

// A city value can hold bidirectional controls. Escaping everything outside printable ASCII keeps one value on one terminal line.
function asciiOnly(text: string): string {
  return text.replace(/[^\u0020-\u007e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function printable(raw: unknown): string {
  return asciiOnly(JSON.stringify(raw));
}

function printableSide(side: SideResult): string {
  return side === 'not-published' ? side : printable(side.raw);
}

// Every group is checked before any line is built, so a bad reply prints nothing from it.
export function summarizeGroups(
  groups: readonly { values: Record<string, unknown>; n: unknown }[],
  spec: SourceSpec,
  classifier: typeof classifyRecord = classifyRecord,
): Summary | CrosscheckFailureKind {
  if (groups.length > MAX_GROUPS) return 'too-many-groups';

  let total = 0;
  for (const group of groups) {
    const n = group.n;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return 'bad-count';
    if (typeof group.values !== 'object' || group.values === null) return 'bad-json';
    for (const value of Object.values(group.values)) {
      if (value !== null && typeof value !== 'string') return 'bad-json';
    }
    total += n;
    if (!Number.isSafeInteger(total)) return 'bad-count';
  }

  const lines: string[] = [];
  let more = 0;
  let equal = 0;
  let less = 0;
  for (const group of groups) {
    const record = classifier(group.values, spec);
    const cityRank = SEVERITY_ORDER.indexOf(record.wholeLine.class);
    const overallRank = SEVERITY_ORDER.indexOf(record.overall);
    const n = group.n as number;
    if (overallRank < cityRank) more += n;
    else if (overallRank === cityRank) equal += n;
    else less += n;
    lines.push(
      [
        'group',
        printable(record.wholeLine.raw),
        printableSide(record.utilitySide),
        printableSide(record.homeSide),
        record.overall,
        String(n),
      ].join('\t'),
    );
  }
  return { lines, total, more, equal, less };
}

// Prints only a failure kind. Any text from the Feed could carry an address.
export async function main(_argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  const fail = (kind: CrosscheckFailureKind): number => {
    io.err(`error: ${kind}`);
    return 1;
  };
  try {
    const outcome = await queryGroupedParts(detroitSpec, deps);
    if (outcome.kind === 'error') return fail('feed-error');
    if (outcome.kind === 'truncated') return fail('too-many-groups');
    if (outcome.kind === 'failed') {
      return fail(outcome.reason === 'bad-json' || outcome.reason === 'bad-shape' ? 'bad-json' : 'transport-limit');
    }

    const summary = summarizeGroups(outcome.groups, detroitSpec);
    if (typeof summary === 'string') return fail(summary);

    for (const line of summary.lines) io.out(line);
    io.out(`rows total ${summary.total}`);
    io.out(`rows more-severe ${summary.more}`);
    io.out(`rows equal ${summary.equal}`);
    io.out(`rows less-severe ${summary.less}`);
    return summary.less > 0 ? 1 : 0;
  } catch {
    return fail('transport-limit');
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
