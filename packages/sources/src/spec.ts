import { SEVERITY_ORDER } from './classify.js';
import { declaredParts } from './parts.js';
import { findRepeatedKey } from './repeatedKey.js';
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
  'order',
  'testBuilding',
  'fieldsHash',
] as const;
const OPTIONAL_FIELDS = [
  'exclude',
  'wholeLine',
  'utilitySide',
  'homeSide',
  'cityField',
  'zipField',
  'timeoutMs',
  'groupTimeoutMs',
  'resource',
  'addressTable',
  'houseNumberField',
  'fractionField',
  'unitField',
] as const;
const FIELDS_HASH = /^[0-9a-f]{64}$/;
// The grouped count column is named n in every dialect, so no declared field may use that name.
const RESERVED_NAMES: readonly string[] = ['n', 'N'];
const GROUP_TIMEOUT_MIN_MS = 1000;
const GROUP_TIMEOUT_MAX_MS = 120000;
const SOCRATA_PATH = /^\/resource\/[a-z0-9]{4}-[a-z0-9]{4}\.json$/;
const CKAN_PATH = '/api/3/action/datastore_search_sql';
// Resource ids are written between double quotes in SQL, so a match cannot hold a quote.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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
  if (RESERVED_NAMES.includes(value)) throw new SpecError(label, 'must not be the reserved name n');
}

// Exact text only. Comparing with the rebuilt text refuses what URL would quietly
// normalize: upper-case host, explicit port, empty query or fragment, dot segments.
// The pieces are joined from URL parts so no scheme literal appears in src/.
function checkSocrataEndpoint(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SpecError('endpoint', 'must be an absolute URL');
  }
  if (url.username !== '' || url.password !== '' || url.port !== '' || url.search !== '' || url.hash !== '') {
    throw new SpecError('endpoint', 'must not carry credentials, a port, a query or a fragment');
  }
  if (!SOCRATA_PATH.test(url.pathname)) {
    throw new SpecError('endpoint', 'must be a resource path of the form /resource/xxxx-xxxx.json');
  }
  if (value !== `${url.protocol}//${url.host}${url.pathname}`) {
    throw new SpecError('endpoint', 'must be written in its plain form');
  }
}

// Same exact-text rule as the Socrata check, for the one CKAN SQL path.
function checkCkanEndpoint(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SpecError('endpoint', 'must be an absolute URL');
  }
  if (url.username !== '' || url.password !== '' || url.port !== '' || url.search !== '' || url.hash !== '') {
    throw new SpecError('endpoint', 'must not carry credentials, a port, a query or a fragment');
  }
  if (url.pathname !== CKAN_PATH) {
    throw new SpecError('endpoint', `must be the path ${CKAN_PATH}`);
  }
  if (value !== `${url.protocol}//${url.host}${url.pathname}`) {
    throw new SpecError('endpoint', 'must be written in its plain form');
  }
}

function checkUuid(value: unknown, label: string): void {
  if (typeof value !== 'string') throw new SpecError(label, 'must be a string');
  if (!UUID.test(value)) throw new SpecError(label, 'must be a lower-case UUID');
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

const ORDER_MIN = 1;
const ORDER_MAX = 9999;
const BUILDING_FIELDS = ['number', 'typedStreet', 'word', 'tail'] as const;
const BUILDING_MAX = 64;
// Printable ASCII only, and none of the characters that could change meaning inside a
// pattern, a query or a page.
const BUILDING_TEXT = /^[\x20-\x7E]+$/;
const BUILDING_FORBIDDEN = /["\\<>{}]/;
const BUILDING_NUMBER = /^[0-9]{1,6}$/;

function checkOrder(value: unknown): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < ORDER_MIN || value > ORDER_MAX) {
    throw new SpecError('order', `must be a whole number from ${ORDER_MIN} to ${ORDER_MAX}`);
  }
}

function checkTestBuilding(value: unknown): void {
  if (!isPlainObject(value)) throw new SpecError('testBuilding', 'must be an object');
  checkOnlyKeys(value, 'testBuilding', BUILDING_FIELDS);
  for (const field of BUILDING_FIELDS) {
    const label = `testBuilding.${field}`;
    if (!Object.hasOwn(value, field)) throw new SpecError(label, 'is required');
    const text = value[field];
    if (typeof text !== 'string') throw new SpecError(label, 'must be a string');
    if (text === '') throw new SpecError(label, 'must not be empty');
    if (text.length > BUILDING_MAX) throw new SpecError(label, `must be at most ${BUILDING_MAX} characters`);
    if (!BUILDING_TEXT.test(text)) throw new SpecError(label, 'must be printable ASCII on one line');
    if (BUILDING_FORBIDDEN.test(text)) {
      throw new SpecError(label, 'must not hold a double quote, backslash, angle bracket or brace');
    }
  }
  if (!BUILDING_NUMBER.test(value.number as string)) {
    throw new SpecError('testBuilding.number', 'must be one to six digits');
  }
}

const STATE_FIPS = /^[0-9]{2}$/;
const PLACE_GEOID = /^[0-9]{7}$/;
const COUNTY_GEOID = /^[0-9]{5}$/;

function checkGeoidList(
  locality: Record<string, unknown>,
  name: 'placeGeoids' | 'countyGeoids',
  shape: RegExp,
  digits: number,
  stateFips: string,
): void {
  const label = `locality.${name}`;
  const list = locality[name];
  if (!Array.isArray(list)) throw new SpecError(label, 'must be a list');
  if (list.length < 1) throw new SpecError(label, 'must not be empty');
  list.forEach((code, i) => {
    const at = `${label}[${i}]`;
    if (typeof code !== 'string' || !shape.test(code)) {
      throw new SpecError(at, `must be a code of exactly ${digits} digits`);
    }
    if (!code.startsWith(stateFips)) throw new SpecError(at, 'must start with locality.stateFips');
  });
}

// The codes decide which specs a Census match can reach, so a malformed one must fail here.
function checkLocality(locality: Record<string, unknown>, spec: Record<string, unknown>): void {
  if (!Object.hasOwn(locality, 'stateFips')) throw new SpecError('locality.stateFips', 'is required');
  const stateFips = locality.stateFips;
  if (typeof stateFips !== 'string' || !STATE_FIPS.test(stateFips)) {
    throw new SpecError('locality.stateFips', 'must be exactly 2 digits');
  }
  const hasPlaces = Object.hasOwn(locality, 'placeGeoids');
  const hasCounties = Object.hasOwn(locality, 'countyGeoids');
  if (hasPlaces) checkGeoidList(locality, 'placeGeoids', PLACE_GEOID, 7, stateFips);
  if (hasCounties) checkGeoidList(locality, 'countyGeoids', COUNTY_GEOID, 5, stateFips);
  if (hasPlaces && hasCounties) {
    throw new SpecError('locality', 'must hold placeGeoids or countyGeoids, not both');
  }
  if (!hasPlaces && !Object.hasOwn(spec, 'cityField') && !Object.hasOwn(spec, 'zipField')) {
    throw new SpecError(
      'locality.placeGeoids',
      'is required when the spec has neither cityField nor zipField',
    );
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
  if (spec.zipField !== undefined) note(spec.zipField, 'zipField');
  if (spec.houseNumberField !== undefined) note(spec.houseNumberField, 'houseNumberField');
  if (spec.fractionField !== undefined) note(spec.fractionField, 'fractionField');
  if (spec.unitField !== undefined) note(spec.unitField, 'unitField');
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
  if (spec.dialect !== 'arcgis' && spec.dialect !== 'socrata' && spec.dialect !== 'ckan') {
    throw new SpecError('dialect', 'must be arcgis, socrata or ckan');
  }
  checkHttps('endpoint', spec.endpoint as string);
  if (spec.dialect === 'socrata') checkSocrataEndpoint(spec.endpoint as string);
  if (spec.dialect === 'ckan') checkCkanEndpoint(spec.endpoint as string);

  if (spec.dialect === 'ckan') {
    if (!Object.hasOwn(spec, 'resource')) throw new SpecError('resource', 'is required for ckan');
    checkUuid(spec.resource, 'resource');
    if (Object.hasOwn(spec, 'addressTable')) {
      const table = spec.addressTable;
      if (!isPlainObject(table)) throw new SpecError('addressTable', 'must be an object');
      const keys = Object.keys(table);
      for (const name of ['resource', 'key', 'leadKey']) {
        if (!keys.includes(name)) throw new SpecError(`addressTable.${name}`, 'is required');
      }
      checkOnlyKeys(table, 'addressTable', ['resource', 'key', 'leadKey']);
      checkUuid(table.resource, 'addressTable.resource');
      checkIdentifier(table.key, 'addressTable.key');
      checkIdentifier(table.leadKey, 'addressTable.leadKey');
    }
  } else {
    if (Object.hasOwn(spec, 'resource')) throw new SpecError('resource', 'is only for ckan');
    if (Object.hasOwn(spec, 'addressTable')) throw new SpecError('addressTable', 'is only for ckan');
  }
  checkHttps('publisherPage', spec.publisherPage as string);
  checkIdentifier(spec.addressField, 'addressField');

  const locality = spec.locality;
  if (!isPlainObject(locality)) throw new SpecError('locality', 'must be an object');
  checkOnlyKeys(locality, 'locality', ['city', 'state', 'stateFips', 'placeGeoids', 'countyGeoids']);
  if (Object.hasOwn(locality, 'city') || !Object.hasOwn(spec, 'zipField')) {
    checkText(locality, 'city', 'locality.city');
  }
  checkText(locality, 'state', 'locality.state');
  checkLocality(locality, spec);

  if (spec.addressPattern !== 'prefix' && spec.addressPattern !== 'spaced' && spec.addressPattern !== 'split') {
    throw new SpecError('addressPattern', 'must be prefix, spaced or split');
  }
  if (spec.addressPattern === 'split') {
    if (!Object.hasOwn(spec, 'houseNumberField')) {
      throw new SpecError('houseNumberField', 'is required for the split pattern');
    }
    checkIdentifier(spec.houseNumberField, 'houseNumberField');
  } else if (Object.hasOwn(spec, 'houseNumberField')) {
    throw new SpecError('houseNumberField', 'is only for the split pattern');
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

  if (typeof spec.fieldsHash !== 'string' || !FIELDS_HASH.test(spec.fieldsHash)) {
    throw new SpecError('fieldsHash', 'must be 64 lowercase hex characters');
  }
  if (Object.hasOwn(spec, 'fractionField')) checkIdentifier(spec.fractionField, 'fractionField');
  if (Object.hasOwn(spec, 'unitField')) checkIdentifier(spec.unitField, 'unitField');
  if (Object.hasOwn(spec, 'cityField')) checkIdentifier(spec.cityField, 'cityField');
  if (Object.hasOwn(spec, 'zipField')) checkIdentifier(spec.zipField, 'zipField');
  if (Object.hasOwn(spec, 'groupTimeoutMs')) {
    const group = spec.groupTimeoutMs;
    if (
      typeof group !== 'number' ||
      !Number.isInteger(group) ||
      group < GROUP_TIMEOUT_MIN_MS ||
      group > GROUP_TIMEOUT_MAX_MS
    ) {
      throw new SpecError(
        'groupTimeoutMs',
        `must be a whole number from ${GROUP_TIMEOUT_MIN_MS} to ${GROUP_TIMEOUT_MAX_MS}`,
      );
    }
  }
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
  checkOrder(spec.order);
  checkTestBuilding(spec.testBuilding);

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
  // JSON.parse keeps the last of two equal keys, so a person reading the file would
  // see one value and the program would use another. The text is valid JSON here.
  const repeated = findRepeatedKey(text);
  if (repeated !== undefined) throw new SpecError(repeated, 'is written twice in the same object');
  assertValidSpec(parsed);
  return parsed;
}
