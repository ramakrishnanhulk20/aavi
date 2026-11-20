import { specFor } from '../src/index.js';
import type { SourceSpec } from '../src/index.js';

// specFor reads a Map, so matching is exact and case-sensitive and inherited names such as constructor never resolve.
export function resolveSource(key: string | undefined): SourceSpec | 'unknown-source' {
  if (typeof key !== 'string' || key === '') return 'unknown-source';
  return specFor(key) ?? 'unknown-source';
}
