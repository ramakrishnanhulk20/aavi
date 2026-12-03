import type {
  Class,
  ClassifiedRecord,
  Part,
  PartResult,
  Side,
  SideResult,
  SourceSpec,
} from './types.js';
import { hedgedLead, namesGalvanized, namesLead } from './leadWord.js';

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

// The one rule that turns a raw value into a class map key. Null means the value
// reads unknown without any lookup. Scripts that report on values use this, so they hold no second copy.
export function engineKeyFor(raw: unknown): string | null {
  let key: string;
  if (typeof raw === 'string') {
    key = trimAscii(raw);
  } else if (typeof raw === 'number' && Number.isSafeInteger(raw) && !Object.is(raw, -0)) {
    key = String(raw);
  } else {
    return null;
  }
  return key === '' ? null : key;
}

// The one place a raw value becomes a class. Every failure is unknown, never a default class (C1, C3).
function readValue(raw: unknown, classMap: unknown): Class {
  try {
    if (typeof classMap !== 'object' || classMap === null || Array.isArray(classMap)) return 'unknown';
    // A map with one bad entry is not trusted for any input.
    for (const mapped of Object.values(classMap)) {
      if (!isClass(mapped)) return 'unknown';
    }
    const key = engineKeyFor(raw);
    if (key === null) return 'unknown';
    // hasOwn keeps "constructor" and "__proto__" from resolving through the prototype chain.
    if (!Object.hasOwn(classMap, key)) return 'unknown';
    const mapped: unknown = (classMap as Record<string, unknown>)[key];
    return isClass(mapped) ? mapped : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function classify(raw: unknown, classMap: unknown): Class {
  return readValue(raw, classMap);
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

// The only place a row value is read. hasOwn stops an inherited property from standing in for a missing field.
function readField(row: object, field: string): unknown {
  return Object.hasOwn(row, field) ? (row as Record<string, unknown>)[field] : null;
}

function readPart(row: object, part: Part, role: PartResult['role']): PartResult {
  const raw = readField(row, part.field);
  return { field: part.field, role, raw, class: readValue(raw, part.classMap) };
}

// A raise-only value the city's map does not list is still read by its words, so a new variant such as
// "LEAD GOOSENECK" cannot leave the answer milder than the city's own text. Official parts never use this (C1).
function raiseFromText(raw: unknown): Class | null {
  const key = engineKeyFor(raw);
  if (key === null) return null;
  if (hedgedLead(key)) return 'unknown';
  if (namesLead(key)) return 'lead';
  if (namesGalvanized(key)) return 'galvanized-requiring-replacement';
  return null;
}

// Lead always wins. Galvanized lifts only an unknown base. A hedged lead name (the word class unknown)
// lifts a base milder than unknown to unknown. A map class of unknown never lifts anything.
function applyRaise(base: Class, raise: readonly Class[], hedged: boolean): Class {
  if (raise.includes('lead')) return 'lead';
  if (base === 'unknown' && raise.includes('galvanized-requiring-replacement')) {
    return 'galvanized-requiring-replacement';
  }
  if (hedged && base === 'non-lead') return 'unknown';
  return base;
}

interface ReadSide {
  official: PartResult | undefined;
  raise: PartResult[];
  raiseClasses: Class[];
  hedged: boolean;
}

function readSide(row: object, side: Side | undefined): ReadSide | undefined {
  if (!side) return undefined;
  const official = side.official ? readPart(row, side.official, 'official') : undefined;
  const raise = (side.raiseOnly ?? []).map((p) => readPart(row, p, 'raise-only'));
  // A side that declares nothing is not published.
  if (!official && raise.length === 0) return undefined;
  const raiseClasses: Class[] = [];
  let hedged = false;
  raise.forEach((part) => {
    raiseClasses.push(part.class);
    const fromText = raiseFromText(part.raw);
    if (fromText === 'unknown') hedged = true;
    else if (fromText !== null) raiseClasses.push(fromText);
  });
  return { official, raise, raiseClasses, hedged };
}

function sideResult(side: ReadSide | undefined): SideResult {
  if (!side) return 'not-published';
  const raiseClasses = side.raiseClasses;
  // A side with no official part has no class. Raise-only values stay in parts, and nothing invents a class for the side.
  const cls = side.official ? applyRaise(side.official.class, raiseClasses, side.hedged) : null;
  const parts = side.official ? [side.official, ...side.raise] : side.raise;
  return { class: cls, parts };
}

export function classifyRecord(
  row: unknown,
  spec: Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>,
): ClassifiedRecord {
  // Fixed text: a row value in an error message could reach a log (C40).
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    throw new TypeError('classifyRecord needs a row object');
  }
  const whole = spec.wholeLine ? readPart(row, spec.wholeLine, 'official') : undefined;
  const util = readSide(row, spec.utilitySide);
  const home = readSide(row, spec.homeSide);

  // Without a whole-line class, both side officials must exist. A missing side is never counted as non-lead (C2).
  if (!whole && (!util?.official || !home?.official)) {
    throw new Error('classifyRecord needs an official part for every side');
  }

  const officials: Class[] = [];
  if (whole) officials.push(whole.class);
  if (util?.official) officials.push(util.official.class);
  if (home?.official) officials.push(home.official.class);
  if (officials.length === 0) {
    throw new Error('classifyRecord needs at least one official part');
  }

  const raise = [...(util?.raiseClasses ?? []), ...(home?.raiseClasses ?? [])];
  const base = overallClass(officials);
  const hedged = Boolean(util?.hedged || home?.hedged);
  return {
    overall: applyRaise(base, raise, hedged),
    base,
    wholeLine: whole ?? 'not-published',
    utilitySide: sideResult(util),
    homeSide: sideResult(home),
  };
}

// The row's date value for a row-field source, else null. Kept here so every row read stays in this file.
export function recordDateValue(row: unknown, spec: Pick<SourceSpec, 'asOf'>): unknown {
  if (spec.asOf.kind !== 'row-field') return null;
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
  return readField(row, spec.asOf.field);
}
