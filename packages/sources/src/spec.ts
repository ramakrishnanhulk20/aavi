import detroit from '../sources/detroit.json' with { type: 'json' };
import { SEVERITY_ORDER } from './classify.js';
import type { SourceSpec } from './types.js';

export class SpecError extends Error {
  readonly field: string;

  constructor(field: string, condition: string) {
    super(`source spec rejected: ${field}: ${condition}`);
    this.name = 'SpecError';
    this.field = field;
  }
}

const MAX_STRING = 2048;
const CLASSES: readonly string[] = SEVERITY_ORDER;

const TEXT_FIELDS = [
  'key',
  'name',
  'publisherPage',
  'dialect',
  'endpoint',
  'addressField',
  'excludeField',
  'excludeValue',
] as const;

// These names go into the where clause unquoted, so they must be plain
// identifiers. A spec then cannot carry query syntax (C20).
const IDENTIFIER_FIELDS = ['addressField', 'excludeField'] as const;
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;

const REQUIRED_FIELDS: readonly string[] = [...TEXT_FIELDS, 'locality', 'wholeLine'];
const SIDE_FIELDS = ['utilitySide', 'homeSide'] as const;
const ALL_FIELDS: readonly string[] = [...REQUIRED_FIELDS, ...SIDE_FIELDS];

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

function checkHttps(field: string, value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SpecError(field, 'must be an absolute URL');
  }
  if (url.protocol !== 'https:') throw new SpecError(field, 'must use the https scheme');
}

// A side set to undefined or null still counts as present and is rejected.
function checkPart(label: string, value: unknown): void {
  if (!isPlainObject(value)) throw new SpecError(label, 'must be an object');
  for (const key of Object.keys(value)) {
    if (key !== 'field' && key !== 'classMap') throw new SpecError(`${label}.${key}`, 'is not a known field');
  }

  const field = value.field;
  if (typeof field !== 'string') throw new SpecError(`${label}.field`, 'must be a string');
  if (field.length < 1 || field.length > MAX_STRING) {
    throw new SpecError(`${label}.field`, `must be 1 to ${MAX_STRING} characters`);
  }
  if (!IDENTIFIER.test(field)) {
    throw new SpecError(`${label}.field`, 'must be a plain field name (letters, digits, underscore)');
  }

  const classMap = value.classMap;
  if (!isPlainObject(classMap)) throw new SpecError(`${label}.classMap`, 'must be an object');
  for (const [key, mapped] of Object.entries(classMap)) {
    if (typeof mapped !== 'string' || !CLASSES.includes(mapped)) {
      throw new SpecError(`${label}.classMap.${key}`, 'must be one of the four classes');
    }
  }
}

// Used for parsed JSON and for hand-built objects, so both meet the same rules.
// It makes no Network_Call and this module imports nothing from net.ts.
export function assertValidSpec(spec: unknown): asserts spec is SourceSpec {
  if (!isPlainObject(spec)) throw new SpecError('spec', 'must be a JSON object');

  for (const field of REQUIRED_FIELDS) {
    if (!Object.hasOwn(spec, field)) throw new SpecError(field, 'is required');
  }
  for (const field of Object.keys(spec)) {
    if (!ALL_FIELDS.includes(field)) throw new SpecError(field, 'is not a known field');
  }

  for (const field of TEXT_FIELDS) checkText(spec, field);

  if (spec.dialect !== 'arcgis') throw new SpecError('dialect', 'must be arcgis, the only implemented dialect');
  for (const field of IDENTIFIER_FIELDS) {
    if (!IDENTIFIER.test(spec[field] as string)) {
      throw new SpecError(field, 'must be a plain field name (letters, digits, underscore)');
    }
  }

  checkHttps('endpoint', spec.endpoint as string);
  checkHttps('publisherPage', spec.publisherPage as string);

  const locality = spec.locality;
  if (!isPlainObject(locality)) throw new SpecError('locality', 'must be an object');
  checkText(locality, 'city', 'locality.city');
  checkText(locality, 'state', 'locality.state');

  checkPart('wholeLine', spec.wholeLine);
  for (const side of SIDE_FIELDS) {
    if (Object.hasOwn(spec, side)) checkPart(side, spec[side]);
  }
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

assertValidSpec(detroit);

export const detroitSpec: SourceSpec = detroit;
