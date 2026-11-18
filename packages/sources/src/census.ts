import { classify, SEVERITY_ORDER } from './classify.js';
import { queryGroupedCounts } from './feed.js';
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
  | 'bad-spec';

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

export async function census(spec: SourceSpec, deps: Deps = {}): Promise<Census> {
  // First, so a missing version stops the run before any call is made (Requirement 17.4).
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

  const outcome = await queryGroupedCounts(spec, deps);
  if (outcome.kind === 'error') throw new CensusError('feed-error');
  if (outcome.kind === 'failed') {
    // A reply of the wrong shape is a content problem, every other reason is the transport.
    throw new CensusError(outcome.reason === 'bad-json' || outcome.reason === 'bad-shape' ? 'bad-json' : 'transport-limit');
  }

  // A Map keeps "__proto__" as an ordinary key until Object.fromEntries makes it an own property.
  const merged = new Map<string, number>();
  for (const group of outcome.groups) {
    const { value, n } = group;
    if (value !== null && typeof value !== 'string') throw new CensusError('bad-json');
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) throw new CensusError('bad-count');
    // Null and empty text both land under "" so the totals match the Feed's own row count.
    const key = value === null ? '' : value;
    merged.set(key, (merged.get(key) ?? 0) + n);
  }

  const counts = Object.fromEntries(SEVERITY_ORDER.map((key) => [key, 0])) as Record<Class, number>;
  let total = 0;
  for (const [raw, n] of merged) {
    counts[classify(raw, spec.wholeLine.classMap)] += n;
    total += n;
  }
  for (const key of SEVERITY_ORDER) {
    if (!Number.isSafeInteger(counts[key])) throw new CensusError('bad-count');
  }

  const now = deps.now ?? (() => new Date());
  return {
    source: spec.key,
    takenAt: now().toISOString(),
    version,
    total,
    counts,
    rawCounts: Object.fromEntries(merged),
  };
}
