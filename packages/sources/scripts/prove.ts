import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { census, CensusError, lookup, SEVERITY_ORDER, specs } from '../src/index.js';
import type { Answer, PartResult, SideResult, SourceSpec } from '../src/index.js';
import { queryCount, queryPartGroups } from '../src/feed.js';
import type { FeedFailReason } from '../src/feed.js';
import type { Deps } from '../src/types.js';
import { BUILDINGS, buildingAddress } from './buildings.js';
import { summarizeGroups } from './crosscheck.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type BlockFailureKind =
  | 'no-building'
  | 'non-answer'
  | 'census-mismatch'
  | 'less-severe'
  | 'unexpected'
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups'
  | 'no-version'
  | 'bad-spec';

export interface BlockResult {
  key: string;
  pass: boolean;
  failureKind?: BlockFailureKind;
}

const USAGE = 'usage: npm run prove -w @aavi/sources';

// Same rule as the crosscheck: a city value can hold bidirectional controls, so everything outside printable ASCII is escaped.
function printable(raw: unknown): string {
  return JSON.stringify(raw).replace(
    /[^\u0020-\u007e]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

function reasonKind(reason: FeedFailReason): BlockFailureKind {
  return reason === 'bad-json' || reason === 'bad-shape' ? 'bad-json' : 'transport-limit';
}

function dateText(asOf: Answer['asOf']): string {
  if (typeof asOf === 'string') return asOf;
  return `${asOf.date} (${asOf.basis})`;
}

function partLine(label: string, part: PartResult): string {
  return `part\t${label}\t${part.field}\t${printable(part.raw)}\t${part.class}`;
}

function sideLines(label: string, side: SideResult): string[] {
  if (side === 'not-published') return [];
  return side.parts.map((part) => partLine(label, part));
}

function answerLines(key: string, answer: Answer): string[] {
  return [
    `source\t${key}`,
    `name\t${answer.sourceName}`,
    `matched address\t${answer.matchedAddress}`,
    `class\t${answer.class}`,
    `base class\t${answer.base}`,
    `record count\t${answer.recordCount}`,
    `record date\t${dateText(answer.asOf)}`,
    ...(answer.wholeLine === 'not-published' ? [] : [partLine('whole line', answer.wholeLine)]),
    ...sideLines('utility side', answer.utilitySide),
    ...sideLines('home side', answer.homeSide),
  ];
}

// Runs one source's block and never throws. Every failure line holds only the key and the kind (C3, C40).
export async function runBlock(
  key: string,
  spec: SourceSpec,
  io: Io,
  deps: Deps = {},
): Promise<BlockResult> {
  let failureKind: BlockFailureKind | undefined;
  const fail = (kind: BlockFailureKind): void => {
    io.out(`${key}\tfail\t${kind}`);
    failureKind ??= kind;
  };
  const result = (): BlockResult =>
    failureKind === undefined ? { key, pass: true } : { key, pass: false, failureKind };

  const building = Object.hasOwn(BUILDINGS, key) ? BUILDINGS[key] : undefined;
  if (building === undefined) {
    fail('no-building');
    return result();
  }

  try {
    const looked = await lookup(spec, buildingAddress(building), deps);
    if (looked.state === 'answer') {
      for (const line of answerLines(key, looked)) io.out(line);
    } else {
      io.out(`${key}\t${looked.state}`);
      fail('non-answer');
    }
  } catch {
    fail('unexpected');
  }

  let censusTotal: number | undefined;
  try {
    const taken = await census(spec, deps);
    censusTotal = taken.total;
    io.out(`census basis\t${taken.basis}`);
    io.out(`census total\t${taken.total}`);
  } catch (error) {
    fail(error instanceof CensusError ? error.kind : 'unexpected');
  }

  try {
    const counted = await queryCount(spec, undefined, deps);
    if (counted.kind === 'count') {
      io.out(`count\t${counted.count}`);
      if (censusTotal !== undefined) {
        const equal = censusTotal === counted.count;
        io.out(`census equals count\t${equal ? 'yes' : 'no'}`);
        if (!equal) fail('census-mismatch');
      }
    } else if (counted.kind === 'failed') {
      fail(reasonKind(counted.reason));
    } else {
      fail(counted.kind === 'bad-count' ? 'bad-count' : 'feed-error');
    }
  } catch {
    fail('unexpected');
  }

  try {
    const groups = await queryPartGroups(spec, deps);
    if (groups.kind === 'groups') {
      const summary = summarizeGroups(groups.groups, spec);
      if (typeof summary === 'string') {
        fail(summary === 'unknown-source' ? 'unexpected' : summary);
      } else if (summary.hasWholeLine) {
        io.out(`rows more-severe\t${summary.more}`);
        io.out(`rows less-severe\t${summary.less}`);
        if (summary.less > 0) fail('less-severe');
      } else {
        for (const cls of SEVERITY_ORDER) io.out(`rows ${cls}\t${summary.byClass[cls]}`);
      }
    } else if (groups.kind === 'failed') {
      fail(reasonKind(groups.reason));
    } else {
      fail(groups.kind === 'truncated' ? 'too-many-groups' : 'feed-error');
    }
  } catch {
    fail('unexpected');
  }

  return result();
}

// Accepts no argument and reads no address from the environment (C40). Every source runs even after a failure.
export async function main(argv: readonly string[], io: Io, deps: Deps = {}): Promise<number> {
  if (argv.length > 0) {
    io.err(USAGE);
    return 2;
  }

  const results: BlockResult[] = [];
  for (const [key, spec] of specs) {
    results.push(await runBlock(key, spec, io, deps));
  }

  for (const r of results) io.out(`${r.key}\t${r.pass ? 'pass' : 'fail'}`);
  const ok = results.every((r) => r.pass);
  io.out(ok ? 'm3: pass' : 'm3: fail');
  return ok ? 0 : 1;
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
