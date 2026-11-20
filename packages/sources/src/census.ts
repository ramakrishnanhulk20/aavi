import { classify, classifyRecord, SEVERITY_ORDER } from './classify.js';
import { queryGroupedCounts, queryPartGroups } from './feed.js';
import { declaredParts } from './parts.js';
import { assertValidSpec } from './spec.js';
import type { Census, Class, Deps, SourceSpec } from './types.js';
import { packageVersion } from './version.js';

export type { Census } from './types.js';

export type CensusErrorKind =
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'no-version'
  | 'bad-spec'
  | 'too-many-groups';

// The kind is the only detail an error carries. A message built from the Feed or a URL
// could leak a value we never want printed, so the message is the kind itself.
export class CensusError extends Error {
  readonly kind: CensusErrorKind;

  constructor(kind: CensusErrorKind) {
    super(kind);
    this.name = 'CensusError';
    this.kind = kind;
  }
}

type Failure =
  | { kind: 'truncated' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: string };

function failFor(outcome: Failure): never {
  if (outcome.kind === 'truncated') throw new CensusError('too-many-groups');
  if (outcome.kind === 'error') throw new CensusError('feed-error');
  // A reply of the wrong shape is a content problem, every other reason is the transport.
  throw new CensusError(outcome.reason === 'bad-json' || outcome.reason === 'bad-shape' ? 'bad-json' : 'transport-limit');
}

function checkCount(n: unknown): number {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new CensusError('bad-count');
  return n;
}

function emptyCounts(): Record<Class, number> {
  return Object.fromEntries(SEVERITY_ORDER.map((key) => [key, 0])) as Record<Class, number>;
}

function checkSums(counts: Record<Class, number>, total: number): void {
  if (!Number.isSafeInteger(total)) throw new CensusError('bad-count');
  for (const key of SEVERITY_ORDER) {
    if (!Number.isSafeInteger(counts[key])) throw new CensusError('bad-count');
  }
}

export async function census(spec: SourceSpec, deps: Deps = {}): Promise<Census> {
  // First, so a missing version stops the run before any call is made.
  let version: string;
  try {
    version = packageVersion();
  } catch {
    throw new CensusError('no-version');
  }

  try {
    assertValidSpec(spec);
  } catch {
    throw new CensusError('bad-spec');
  }

  const counts = emptyCounts();
  let total = 0;
  // A Map keeps "__proto__" as an ordinary key until Object.fromEntries makes it an own property.
  const merged = new Map<string, number>();
  let basis: Census['basis'];

  const wholeLine = spec.wholeLine;
  if (wholeLine) {
    basis = 'city class';
    const outcome = await queryGroupedCounts(spec, deps);
    if (outcome.kind !== 'groups') failFor(outcome);
    for (const group of outcome.groups) {
      const { value, n } = group;
      if (value !== null && typeof value !== 'string') throw new CensusError('bad-json');
      const count = checkCount(n);
      // Null and empty text both land under "" so the totals match the Feed's own row count.
      const key = value === null ? '' : value;
      merged.set(key, (merged.get(key) ?? 0) + count);
    }
    for (const [raw, n] of merged) {
      counts[classify(raw, wholeLine.classMap)] += n;
      total += n;
    }
  } else {
    basis = 'combined sides';
    const fields = [...new Set(declaredParts(spec).map((d) => d.part.field))];
    const outcome = await queryPartGroups(spec, deps);
    if (outcome.kind !== 'groups') failFor(outcome);
    for (const group of outcome.groups) {
      const raws = fields.map((f) => group.values[f]);
      for (const raw of raws) {
        // JSON.stringify writes -0 as 0, so the key below would merge it with a real 0.
        // JSON.stringify writes -0 as 0, so the key below would merge it with a real 0.
        if (raw !== null && typeof raw !== 'string' && !(typeof raw === 'number' && Number.isSafeInteger(raw) && !Object.is(raw, -0))) {
          throw new CensusError('bad-json');
        }
      }
      const count = checkCount(group.n);
      const key = JSON.stringify(raws);
      merged.set(key, (merged.get(key) ?? 0) + count);
      let overall: Class;
      try {
        overall = classifyRecord(group.values, spec).overall;
      } catch {
        throw new CensusError('bad-spec');
      }
      counts[overall] += count;
      total += count;
    }
  }
  checkSums(counts, total);

  const now = deps.now ?? (() => new Date());
  return {
    source: spec.key,
    takenAt: now().toISOString(),
    version,
    basis,
    total,
    counts,
    rawCounts: Object.fromEntries(merged),
  };
}
