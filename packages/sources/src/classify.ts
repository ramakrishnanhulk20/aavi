import type { Class, Part, PartResult, RecordResult, SideResult, SourceSpec } from './types.js';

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

export function classify(rawValue: unknown, classMap: unknown): Class {
  if (typeof rawValue !== 'string') return 'unknown';
  if (typeof classMap !== 'object' || classMap === null || Array.isArray(classMap)) return 'unknown';
  const trimmed = trimAscii(rawValue);
  if (trimmed === '') return 'unknown';
  // hasOwn keeps "constructor" and "__proto__" from resolving through the prototype chain.
  if (!Object.hasOwn(classMap, trimmed)) return 'unknown';
  const mapped: unknown = (classMap as Record<string, unknown>)[trimmed];
  return isClass(mapped) ? mapped : 'unknown';
}

// The only place a row value is read. hasOwn stops an inherited property from standing in for a missing field.
function readField(row: object, field: string): unknown {
  return Object.hasOwn(row, field) ? (row as Record<string, unknown>)[field] : null;
}

function readPart(row: object, part: Part): PartResult {
  const raw = readField(row, part.field);
  return { raw, class: classify(raw, part.classMap) };
}

export function classifyRecord(
  row: unknown,
  spec: Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>,
): RecordResult {
  // Fixed text: a row value in an error message could reach a log (C40).
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    throw new TypeError('classifyRecord needs a row object');
  }
  const wholeLine = readPart(row, spec.wholeLine);
  const utilitySide: SideResult = spec.utilitySide ? readPart(row, spec.utilitySide) : 'not-published';
  const homeSide: SideResult = spec.homeSide ? readPart(row, spec.homeSide) : 'not-published';
  const classes: Class[] = [wholeLine.class];
  if (utilitySide !== 'not-published') classes.push(utilitySide.class);
  if (homeSide !== 'not-published') classes.push(homeSide.class);
  return { overall: overallClass(classes), wholeLine, utilitySide, homeSide };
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
