import { depsFromEnv } from './appToken.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyRecord, engineKeyFor, SEVERITY_ORDER } from '../src/classify.js';
import { declaredParts } from '../src/parts.js';
import { SpecError } from '../src/spec.js';
import { fieldFingerprint, fingerprintFields, groupCap, queryCount, queryFieldList, queryPartGroups } from '../src/feed.js';
import type { Class, ClassifiedRecord, SourceSpec } from '../src/types.js';
import type { Deps } from '../src/types.js';
import type { Summary } from './crosscheck.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type GateKind =
  | 'unknown-source'
  | 'bad-spec'
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups'
  | 'count-mismatch'
  | 'less-severe'
  | 'fields-changed';

export interface ValueLine {
  field: string;
  role:
    | 'wholeLine'
    | 'utilitySide.official'
    | 'utilitySide.raiseOnly'
    | 'homeSide.official'
    | 'homeSide.raiseOnly';
  raw: unknown;
  class: Class;
  count: number;
  mark: 'unlisted' | 'blank' | undefined;
}

export interface UnusedKeyLine {
  field: string;
  key: string;
  class: Class;
}

export interface Registry {
  specFor: (key: string) => SourceSpec | undefined;
}

const USAGE = 'usage: npm run gate -w @aavi/sources -- <source>';

// Same rule as scripts/crosscheck.ts. That file is loaded only after the registry, so the rule is repeated here and kept to two lines.
function asciiOnly(text: string): string {
  return text.replace(/[^\u0020-\u007e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function printable(raw: unknown): string {
  return asciiOnly(JSON.stringify(raw));
}

function isGroupValue(value: unknown): boolean {
  if (value === null || typeof value === 'string') return true;
  return typeof value === 'number' && Number.isSafeInteger(value) && !Object.is(value, -0);
}

function partClasses(record: ClassifiedRecord): Map<string, Class> {
  const out = new Map<string, Class>();
  if (record.wholeLine !== 'not-published') out.set(record.wholeLine.field, record.wholeLine.class);
  for (const side of [record.utilitySide, record.homeSide]) {
    if (side === 'not-published') continue;
    for (const part of side.parts) out.set(part.field, part.class);
  }
  return out;
}

function roleOf(slot: string, role: 'official' | 'raise-only'): ValueLine['role'] {
  if (slot === 'wholeLine') return 'wholeLine';
  return `${slot}.${role === 'official' ? 'official' : 'raiseOnly'}` as ValueLine['role'];
}

function isBlank(raw: unknown): boolean {
  return raw === null || (typeof raw === 'string' && engineKeyFor(raw) === null);
}

// Classes come from classifyRecord and the unlisted test from engineKeyFor, so this file holds no second copy of either rule (C8).
export function scanValues(
  groups: readonly { values: Record<string, unknown>; n: unknown }[],
  spec: SourceSpec,
  classifier: typeof classifyRecord = classifyRecord,
): { values: ValueLine[]; unused: UnusedKeyLine[] } | GateKind {
  if (groups.length > groupCap(spec)) return 'too-many-groups';
  for (const group of groups) {
    if (typeof group.n !== 'number' || !Number.isSafeInteger(group.n) || group.n < 0) return 'bad-count';
    if (typeof group.values !== 'object' || group.values === null) return 'bad-json';
    for (const value of Object.values(group.values)) {
      if (!isGroupValue(value)) return 'bad-json';
    }
  }

  const parts = declaredParts(spec);
  const seen = new Map<string, Map<string, ValueLine>>();
  const keysSeen = new Map<string, Set<string>>();
  for (const declared of parts) {
    seen.set(declared.part.field, new Map());
    keysSeen.set(declared.part.field, new Set());
  }

  for (const group of groups) {
    const classes = partClasses(classifier(group.values, spec));
    for (const declared of parts) {
      const field = declared.part.field;
      const raw = Object.hasOwn(group.values, field) ? group.values[field] : null;
      const id = JSON.stringify(raw);
      const table = seen.get(field) as Map<string, ValueLine>;
      const key = engineKeyFor(raw);
      if (key !== null) (keysSeen.get(field) as Set<string>).add(key);
      const existing = table.get(id);
      if (existing !== undefined) {
        existing.count += group.n as number;
        continue;
      }
      let mark: ValueLine['mark'];
      if (isBlank(raw)) mark = 'blank';
      else if (key !== null && !Object.hasOwn(declared.part.classMap, key)) mark = 'unlisted';
      table.set(id, {
        field,
        role: roleOf(declared.slot, declared.role),
        raw,
        class: classes.get(field) ?? 'unknown',
        count: group.n as number,
        mark,
      });
    }
  }

  const values: ValueLine[] = [];
  const unused: UnusedKeyLine[] = [];
  for (const declared of parts) {
    const field = declared.part.field;
    values.push(...(seen.get(field) as Map<string, ValueLine>).values());
    for (const key of Object.keys(declared.part.classMap)) {
      if ((keysSeen.get(field) as Set<string>).has(key)) continue;
      const probe = classifier({ [field]: key }, spec);
      unused.push({ field, key, class: partClasses(probe).get(field) ?? 'unknown' });
    }
  }
  return { values, unused };
}

function feedKind(outcome: { kind: string; reason?: string }): GateKind {
  if (outcome.kind === 'truncated') return 'too-many-groups';
  if (outcome.kind === 'bad-count') return 'bad-count';
  if (outcome.kind === 'failed') {
    return outcome.reason === 'bad-json' || outcome.reason === 'bad-shape' ? 'bad-json' : 'transport-limit';
  }
  return 'feed-error';
}

function printShape(spec: SourceSpec, io: Io): void {
  io.out(`dialect ${spec.dialect}`);
  for (const declared of declaredParts(spec)) {
    io.out(`part ${declared.part.field} ${roleOf(declared.slot, declared.role)}`);
  }
  io.out(`address pattern ${spec.addressPattern}`);
  io.out(`locality ${Object.keys(spec.locality).join(' ')}`);
  io.out(`record date ${spec.asOf.kind}`);
}

function printValues(spec: SourceSpec, scan: { values: ValueLine[]; unused: UnusedKeyLine[] }, io: Io): void {
  for (const declared of declaredParts(spec)) {
    const field = declared.part.field;
    for (const line of scan.values) {
      if (line.field !== field) continue;
      const cells = ['value', field, printable(line.raw), line.class, String(line.count)];
      if (line.mark !== undefined) cells.push(line.mark);
      io.out(cells.join('\t'));
    }
    for (const line of scan.unused) {
      if (line.field !== field) continue;
      io.out(['value', field, printable(line.key), line.class, '0', 'not seen'].join('\t'));
    }
  }
}

async function loadSummarizer(): Promise<(groups: readonly { values: Record<string, unknown>; n: unknown }[], spec: SourceSpec) => Summary | GateKind> {
  const crosscheck = await import('./crosscheck.js');
  return (groups, spec) => {
    const summary = crosscheck.summarizeGroups(groups, spec);
    if (typeof summary !== 'string') return summary;
    return summary === 'unknown-source' ? 'feed-error' : summary;
  };
}

// Prints only a Gate_Kind for a failure. A message, URL or body from the Feed could carry text from a home's record (C3, C40).
export async function main(
  argv: readonly string[],
  io: Io,
  deps: Deps = {},
  loadRegistry: () => Promise<Registry> = () => import('../src/specs.js'),
): Promise<number> {
  if (argv.length !== 1) {
    io.err(USAGE);
    return 2;
  }
  const key = argv[0];

  // The registry validates every bundled spec as it loads. A bad file must end as a verdict, not as a crash before main.
  let registry: Registry;
  let summarize: Awaited<ReturnType<typeof loadSummarizer>>;
  try {
    registry = await loadRegistry();
    summarize = await loadSummarizer();
  } catch (error) {
    io.out('gate: fail bad-spec');
    if (error instanceof SpecError) io.out(error.field);
    return 1;
  }

  const spec = typeof key === 'string' && key !== '' ? registry.specFor(key) : undefined;
  if (spec === undefined) {
    io.err('error: unknown-source');
    return 1;
  }

  const fail = (kind: GateKind): number => {
    io.out(`gate: fail ${kind}`);
    return 1;
  };

  try {
    printShape(spec, io);

    const listed = await queryFieldList(spec, deps);
    if (listed.kind !== 'fields') return fail(feedKind(listed));
    const covered = new Set(fingerprintFields(spec));
    const live = fieldFingerprint(listed.fields.filter((f) => covered.has(f.name)));
    io.out(`fields sha256 live: ${live}`);
    io.out(`fields sha256 spec: ${spec.fieldsHash}`);
    if (live !== spec.fieldsHash) return fail('fields-changed');

    const counted = await queryCount(spec, undefined, deps);
    if (counted.kind !== 'count') return fail(feedKind(counted));
    const fetched = await queryPartGroups(spec, deps);
    if (fetched.kind !== 'groups') return fail(feedKind(fetched));

    const summary = summarize(fetched.groups, spec);
    if (typeof summary === 'string') return fail(summary);
    const scan = scanValues(fetched.groups, spec);
    if (typeof scan === 'string') return fail(scan);

    printValues(spec, scan, io);
    io.out(`rows total ${counted.count}`);
    io.out(`rows grouped ${summary.total}`);
    for (const cls of SEVERITY_ORDER) io.out(`rows ${cls} ${summary.byClass[cls]}`);
    if (summary.hasWholeLine) {
      io.out(`rows more-severe ${summary.more}`);
      io.out(`rows equal ${summary.equal}`);
      io.out(`rows less-severe ${summary.less}`);
    }
    for (const declared of declaredParts(spec)) {
      const unlisted = scan.values.filter((v) => v.field === declared.part.field && v.mark === 'unlisted').length;
      if (unlisted > 0) io.out(`warning: field ${declared.part.field} has ${unlisted} unlisted value(s)`);
    }

    if (summary.total !== counted.count) return fail('count-mismatch');
    if (summary.hasWholeLine && summary.less > 0) return fail('less-severe');
    io.out('gate: pass');
    return 0;
  } catch {
    return fail('feed-error');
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
