import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyRecord, SEVERITY_ORDER } from '../src/index.js';
import { resolveSource } from './resolveSource.js';
import { detroitSpec } from '../src/specs.js';
import type { Class, ClassifiedRecord, SourceSpec } from '../src/index.js';
import { groupCap, queryPartGroups } from '../src/feed.js';
import type { Deps } from '../src/types.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type CrosscheckFailureKind =
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups'
  | 'unknown-source';

export interface Summary {
  lines: string[];
  total: number;
  more: number;
  equal: number;
  less: number;
  hasWholeLine: boolean;
  byClass: Record<Class, number>;
}

// A city value can hold bidirectional controls. Escaping everything outside printable ASCII keeps one value on one terminal line.
function asciiOnly(text: string): string {
  return text.replace(/[^\u0020-\u007e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function printable(raw: unknown): string {
  return asciiOnly(JSON.stringify(raw));
}

function printableParts(record: ClassifiedRecord): string[] {
  const out: string[] = [];
  if (record.wholeLine !== 'not-published') out.push(printable(record.wholeLine.raw));
  for (const side of [record.utilitySide, record.homeSide]) {
    if (side === 'not-published') continue;
    for (const part of side.parts) out.push(printable(part.raw));
  }
  return out;
}

// Some cities send status codes as JSON numbers. This is the same rule as the side-only census and the classifier: text, null or a safe integer. Number.isSafeInteger accepts -0, which has no decimal key, so it is refused here.
function isGroupValue(value: unknown): boolean {
  if (value === null || typeof value === 'string') return true;
  return typeof value === 'number' && Number.isSafeInteger(value) && !Object.is(value, -0);
}

// Every group is checked before any line is built, so a bad reply prints nothing from it.
export function summarizeGroups(
  groups: readonly { values: Record<string, unknown>; n: unknown }[],
  spec: SourceSpec,
  classifier: typeof classifyRecord = classifyRecord,
): Summary | CrosscheckFailureKind {
  if (groups.length > groupCap(spec)) return 'too-many-groups';

  let total = 0;
  for (const group of groups) {
    const n = group.n;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return 'bad-count';
    if (typeof group.values !== 'object' || group.values === null) return 'bad-json';
    for (const value of Object.values(group.values)) {
      if (!isGroupValue(value)) return 'bad-json';
    }
    total += n;
    if (!Number.isSafeInteger(total)) return 'bad-count';
  }

  const lines: string[] = [];
  let more = 0;
  let equal = 0;
  let less = 0;
  const byClass = Object.fromEntries(SEVERITY_ORDER.map((c) => [c, 0])) as Record<Class, number>;
  const hasWholeLine = spec.wholeLine !== undefined;
  for (const group of groups) {
    const record = classifier(group.values, spec);
    const n = group.n as number;
    byClass[record.overall] += n;
    if (record.wholeLine !== 'not-published') {
      const cityRank = SEVERITY_ORDER.indexOf(record.wholeLine.class);
      const overallRank = SEVERITY_ORDER.indexOf(record.overall);
      if (overallRank < cityRank) more += n;
      else if (overallRank === cityRank) equal += n;
      else less += n;
    }
    lines.push(
      [
        'group',
        ...printableParts(record),
        record.overall,
        String(n),
      ].join('\t'),
    );
  }
  return { lines, total, more, equal, less, hasWholeLine, byClass };
}

// Prints only a failure kind. Any text from the Feed could carry an address.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  const fail = (kind: CrosscheckFailureKind): number => {
    io.err(`error: ${kind}`);
    return 1;
  };
  try {
    if (argv.length > 1) {
      io.err('usage: npm run crosscheck -w @aavi/sources -- [<source>]');
      return 2;
    }
    const spec = resolveSource(argv.length === 1 ? argv[0] : detroitSpec.key);
    if (spec === 'unknown-source') return fail('unknown-source');
    const outcome = await queryPartGroups(spec, deps);
    if (outcome.kind === 'error') return fail('feed-error');
    if (outcome.kind === 'truncated') return fail('too-many-groups');
    if (outcome.kind === 'failed') {
      return fail(outcome.reason === 'bad-json' || outcome.reason === 'bad-shape' ? 'bad-json' : 'transport-limit');
    }

    const summary = summarizeGroups(outcome.groups, spec);
    if (typeof summary === 'string') return fail(summary);

    for (const line of summary.lines) io.out(line);
    io.out(`rows total ${summary.total}`);
    if (!summary.hasWholeLine) {
      for (const cls of SEVERITY_ORDER) io.out(`rows ${cls} ${summary.byClass[cls]}`);
      return 0;
    }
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
  }, depsFromEnv(process.env));
}
