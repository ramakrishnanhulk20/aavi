import type { Class, SourceSpec } from './types.js';

export const SEVERITY_ORDER: readonly Class[] = [
  'lead',
  'galvanized-requiring-replacement',
  'unknown',
  'non-lead',
];

function isClass(value: unknown): value is Class {
  return typeof value === 'string' && (SEVERITY_ORDER as readonly string[]).includes(value);
}

function isTrimChar(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0d || code === 0x0a;
}

// String.prototype.trim also strips U+00A0 and U+FEFF. A padded value must not
// quietly become a listed key, so only the four characters in the spec are removed.
function trimAscii(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isTrimChar(text.charCodeAt(start))) start++;
  while (end > start && isTrimChar(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

export function classify(rawValue: unknown, spec: Pick<SourceSpec, 'classMap'>): Class {
  if (typeof rawValue !== 'string') return 'unknown';
  const trimmed = trimAscii(rawValue);
  if (trimmed === '') return 'unknown';
  // hasOwn keeps "constructor" and "__proto__" from resolving through the prototype chain.
  if (!Object.hasOwn(spec.classMap, trimmed)) return 'unknown';
  const mapped: unknown = spec.classMap[trimmed];
  return isClass(mapped) ? mapped : 'unknown';
}

export function overallClass(classes: readonly Class[]): Class {
  if (classes.length === 0) {
    throw new Error('overallClass needs at least one class');
  }
  let worst = SEVERITY_ORDER.length - 1;
  for (const c of classes) {
    const rank = SEVERITY_ORDER.indexOf(c);
    if (rank === -1) throw new Error('overallClass received a value that is not a class');
    if (rank < worst) worst = rank;
  }
  return SEVERITY_ORDER[worst] as Class;
}
