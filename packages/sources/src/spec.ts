import { SEVERITY_ORDER } from './classify.js';
import { declaredParts } from './parts.js';
import type { SourceSpec } from './types.js';

// `field` is the path of the first failure, in dot and bracket notation.
export class SpecError extends Error {
  readonly field: string;

  constructor(field: string, condition: string) {
    super(`source spec rejected: ${field}: ${condition}`);
    this.name = 'SpecError';
    this.field = field;
  }
}

const MAX_STRING = 2048;
const MAX_RAISE_ONLY = 20;
const CLASSES: readonly string[] = SEVERITY_ORDER;

// Names go into the where clause unquoted, so they must be plain identifiers.
// A spec then cannot carry query syntax (C20).
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;

const REQUIRED_FIELDS = [
  'key',
  'name',
  'publisherPage',
  'dialect',
  'endpoint',
  'locality',
  'addressField',
  'addressPattern',
  'asOf',
] as const;
const OPTIONAL_FIELDS = ['exclude', 'wholeLine', 'utilitySide', 'homeSide', 'cityField', 'timeoutMs'] as const;
// Slow city servers need more than the default, but an unbounded wait would break C21.
const TIMEOUT_MIN_MS = 1000;
const TIMEOUT_MAX_MS = 30000;
const KNOWN_FIELDS: readonly string[] = [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS];
const SIDE_SLOTS = ['utilitySide', 'homeSide'] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkText(obj: Record<string, unknown>, field: string, label = field): string {
  const value = obj[field];
  if (typeof value !== 'string') throw new SpecError(label, 'must be a string');
  if (value === '') throw new SpecError(label, 'must not be empty');
  if (value.length > MAX_STRING) throw new SpecError(label, `must be at most ${MAX_STRING} characters`);
  return value;
}

function checkIdentifier(value: unknown, label: string): void {
  if (typeof value !== 'string') throw new SpecError(label, 'must be a string');
  if (value.length < 1 || value.length > MAX_STRING) {
    throw new SpecError(label, `must be 1 to ${MAX_STRING} characters`);
  }
  if (!IDENTIFIER.test(value)) {
    throw new SpecError(label, 'must be a plain field name (letters, digits, underscore)');
  }
}

function checkHttps(field: string, value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SpecError(field, 'must be an absolute URL');
  }
  if (url.protocol !== 'https:') throw new SpecError(field, 'must use the https scheme');
}

function checkOnlyKeys(obj: Record<string, unknown>, label: string, allowed: readonly string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new SpecError(`${label}.${key}`, 'is not a known field');
  }
}

// Shape only. The class map values are checked later, after every shape rule.
function checkPartShape(label: string, value: unknown): void {
  if (!isPlainObject(value)) throw new SpecError(label, 'must be an object');
  checkOnlyKeys(value, label, ['field', 'classMap']);
  checkIdentifier(value.field, `${label}.field`);
  if (!isPlainObject(value.classMap)) throw new SpecError(`${label}.classMap`, 'must be an object');
}

function checkSideShape(label: string, value: unknown): void {
  if (!isPlainObject(value)) throw new SpecError(label, 'must be an object');
  checkOnlyKeys(value, label, ['official', 'raiseOnly']);
  const hasOfficial = Object.hasOwn(value, 'official');
  const hasRaise = Object.hasOwn(value, 'raiseOnly');
  if (!hasOfficial && !hasRaise) throw new SpecError(label, 'needs official, raiseOnly, or both');
  if (hasOfficial) checkPartShape(`${label}.official`, value.official);
  if (hasRaise) {
    const list = value.raiseOnly;
    if (!Array.isArray(list)) throw new SpecError(`${label}.raiseOnly`, 'must be a list');
    if (list.length < 1 || list.length > MAX_RAISE_ONLY) {
      throw new SpecError(`${label}.raiseOnly`, `must hold 1 to ${MAX_RAISE_ONLY} parts`);
    }
    list.forEach((part, i) => checkPartShape(`${label}.raiseOnly[${i}]`, part));
  }
}

function checkAsOf(value: unknown): void {
  if (!isPlainObject(value)) throw new SpecError('asOf', 'must be an object');
  const kind = value.kind;
  if (kind === 'none' || kind === 'layer-edit') {
    checkOnlyKeys(value, 'asOf', ['kind']);
  } else if (kind === 'row-field') {
    checkOnlyKeys(value, 'asOf', ['kind', 'field']);
    checkIdentifier(value.field, 'asOf.field');
  } else {
    throw new SpecError('asOf.kind', 'must be none, row-field or layer-edit');
  }
}

function checkDuplicateFields(spec: SourceSpec): void {
  const seen = new Map<string, string>();
  const note = (name: string, path: string): void => {
    const first = seen.get(name);
    if (first !== undefined) {
      throw new SpecError(path, `repeats the field name ${name}, first used at ${first}`);
    }
    seen.set(name, path);
  };
  note(spec.addressField, 'addressField');
  if (spec.exclude) note(spec.exclude.field, 'exclude.field');
  if (spec.asOf.kind === 'row-field') note(spec.asOf.field, 'asOf.field');
  if (spec.cityField !== undefined) note(spec.cityField, 'cityField');
  for (const declared of declaredParts(spec)) note(declared.part.field, `${declared.path}.field`);
}

// Used for parsed JSON and for hand-built objects, so both meet the same rules.
// It makes no network call and imports nothing from net.ts.
export function assertValidSpec(spec: unknown): asserts spec is SourceSpec {
  if (!isPlainObject(spec)) throw new SpecError('spec', 'must be a JSON object');

  for (const field of REQUIRED_FIELDS) {
    if (!Object.hasOwn(spec, field)) throw new SpecError(field, 'is required');
  }
  for (const field of ['excludeField', 'excludeValue']) {
    if (Object.hasOwn(spec, field)) throw new SpecError(field, 'moved into exclude');
  }
  for (const field of Object.keys(spec)) {
    if (!KNOWN_FIELDS.includes(field)) throw new SpecError(field, 'is not a known field');
  }

  for (const field of ['key', 'name', 'publisherPage', 'dialect', 'endpoint', 'addressField']) {
    checkText(spec, field);
  }
  if (spec.dialect !== 'arcgis') throw new SpecError('dialect', 'must be arcgis, the only implemented dialect');
  checkHttps('endpoint', spec.endpoint as string);
  checkHttps('publisherPage', spec.publisherPage as string);
  checkIdentifier(spec.addressField, 'addressField');

  const locality = spec.locality;
  if (!isPlainObject(locality)) throw new SpecError('locality', 'must be an object');
  checkOnlyKeys(locality, 'locality', ['city', 'state']);
  checkText(locality, 'city', 'locality.city');
  checkText(locality, 'state', 'locality.state');

  if (spec.addressPattern !== 'prefix' && spec.addressPattern !== 'spaced') {
    throw new SpecError('addressPattern', 'must be prefix or spaced');
  }

  if (Object.hasOwn(spec, 'exclude')) {
    const exclude = spec.exclude;
    if (!isPlainObject(exclude)) throw new SpecError('exclude', 'must be an object');
    checkOnlyKeys(exclude, 'exclude', ['field', 'value']);
    checkIdentifier(exclude.field, 'exclude.field');
    const value = exclude.value;
    if (typeof value !== 'string') throw new SpecError('exclude.value', 'must be a string');
    if (value.length < 1 || value.length > MAX_STRING) {
      throw new SpecError('exclude.value', `must be 1 to ${MAX_STRING} characters`);
    }
  }

  if (Object.hasOwn(spec, 'cityField')) checkIdentifier(spec.cityField, 'cityField');
  if (Object.hasOwn(spec, 'timeoutMs')) {
    const timeout = spec.timeoutMs;
    if (
      typeof timeout !== 'number' ||
      !Number.isInteger(timeout) ||
      timeout < TIMEOUT_MIN_MS ||
      timeout > TIMEOUT_MAX_MS
    ) {
      throw new SpecError('timeoutMs', `must be a whole number from ${TIMEOUT_MIN_MS} to ${TIMEOUT_MAX_MS}`);
    }
  }

  checkAsOf(spec.asOf);

  if (Object.hasOwn(spec, 'wholeLine')) checkPartShape('wholeLine', spec.wholeLine);
  for (const slot of SIDE_SLOTS) {
    if (Object.hasOwn(spec, slot)) checkSideShape(slot, spec[slot]);
  }
  if (!Object.hasOwn(spec, 'wholeLine')) {
    for (const slot of SIDE_SLOTS) {
      if (!Object.hasOwn(spec, slot)) throw new SpecError(slot, 'is required when there is no wholeLine');
      const side = spec[slot] as Record<string, unknown>;
      if (!Object.hasOwn(side, 'official')) {
        throw new SpecError(`${slot}.official`, 'is required when there is no wholeLine');
      }
    }
  }

  const shaped = spec as unknown as SourceSpec;
  for (const declared of declaredParts(shaped)) {
    for (const [key, mapped] of Object.entries(declared.part.classMap)) {
      if (typeof mapped !== 'string' || !CLASSES.includes(mapped)) {
        throw new SpecError(`${declared.path}.classMap.${key}`, 'must be one of the four classes');
      }
    }
  }

  checkDuplicateFields(shaped);
}

export function parseSpec(text: string): SourceSpec {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SpecError('spec', 'is not valid JSON');
  }
  assertValidSpec(parsed);
  return parsed;
}
