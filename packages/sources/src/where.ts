import { asciiUpper } from './address.js';
import type { HomeKey } from './address.js';
import { quoteLiteral } from './quote.js';
import type { SourceSpec } from './types.js';

// Socrata builders leave the where parameter out when the text equals this.
export const MATCH_ALL = '1=1';

export type ColumnWriter = (field: string) => string;

// A dialect hands the builder its own way of writing field names and a last veto on each quoted value.
export interface FilterStyle {
  column: ColumnWriter;
  accepts(quotedValue: string): boolean;
}

export const BARE_STYLE: FilterStyle = { column: (field) => field, accepts: () => true };

// The one place a value becomes text. quoteLiteral makes it, then the dialect may refuse it.
function quote(style: FilterStyle, text: string): string | null {
  const quoted = quoteLiteral(text);
  if (quoted === null) return null;
  return style.accepts(quoted) ? quoted : null;
}

// The quoted literal always starts and ends with one quote, so the text between them is the escaped value.
function inner(quoted: string): string {
  return quoted.slice(1, -1);
}

function exclusionFor(field: string, quotedValue: string): string {
  return `(${field} IS NULL OR ${field} <> ${quotedValue})`;
}

// The one list of street types and the one list of direction words. A city may write either of them another way
// than the Geocoder does, so the filter never asks for them.
const STREET_TYPE_WORDS: ReadonlySet<string> = new Set([
  'ST', 'STREET', 'AVE', 'AV', 'AVENUE', 'RD', 'ROAD', 'DR', 'DRIVE', 'LN', 'LANE', 'BLVD', 'BOULEVARD',
  'CT', 'COURT', 'PL', 'PLACE', 'WAY', 'TER', 'TERRACE', 'CIR', 'CIRCLE', 'PKWY', 'PARKWAY', 'HWY', 'HIGHWAY',
  'TRL', 'TRAIL', 'SQ', 'SQUARE',
]);

const DIRECTION_WORDS: ReadonlySet<string> = new Set([
  'N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'NORTH', 'SOUTH', 'EAST', 'WEST',
]);

// The longest word left after the direction words and street types are dropped, the first on a tie.
// With no word left, the whole street part, so the filter never asks for less than something.
function coreWord(streetPart: string): string {
  const upper = asciiUpper(streetPart);
  let core = '';
  for (const word of upper.split(/\s+/)) {
    if (word === '' || DIRECTION_WORDS.has(word) || STREET_TYPE_WORDS.has(word)) continue;
    if (word.length > core.length) core = word;
  }
  return core === '' ? upper : core;
}

// The four places a whole word can sit in a text: alone, first, last, or in the middle. A street whose name only
// holds the word (a one-letter street inside any name, 4TH inside 14TH) is another street. Fetching it fills the
// candidate list, and a full list is never answered. `lead` is the text before the street, and `word` is escaped.
function wholeWordClause(column: string, lead: string, word: string): string {
  const patterns = [`${lead}${word}`, `${lead}${word} %`, `${lead}% ${word}`, `${lead}% ${word} %`];
  return `(${patterns.map((pattern) => `UPPER(${column}) LIKE '${pattern}'`).join(' OR ')})`;
}

// Built only from the Geocoder's parts and the spec, never from the typed text. The filter asks for the house
// number and one whole word of the street, so a record of the same home written another way is still fetched.
// It only narrows the candidates: the exact match is decided later.
// Returns null when quoting refuses a value: no clause exists, so no query runs.
export function buildCandidateWhere(
  spec: SourceSpec,
  key: HomeKey,
  style: FilterStyle = BARE_STYLE,
): string | null {
  const number = quote(style, asciiUpper(key.houseNumber));
  const lineNumber = quote(style, asciiUpper(key.firstToken ?? key.houseNumber));
  // The whole street part is still quoted, so text the quote refuses is refused as before, even when the core word is clean.
  const street = quote(style, asciiUpper(key.streetPart));
  const core = quote(style, coreWord(key.streetPart));
  if (number === null || lineNumber === null || street === null || core === null) return null;

  let quotedExclude: string | null = null;
  if (spec.exclude !== undefined) {
    quotedExclude = quote(style, spec.exclude.value);
    if (quotedExclude === null) return null;
  }

  // Every % is written here, after quote accepted the text. quoteLiteral refuses % and _.
  let base: string;
  if (spec.addressPattern === 'split') {
    if (spec.houseNumberField === undefined) return null;
    base =
      `${style.column(spec.houseNumberField)} = ${number}` +
      ` AND ${wholeWordClause(style.column(spec.addressField), '', inner(core))}`;
  } else {
    base = wholeWordClause(style.column(spec.addressField), `${inner(lineNumber)} `, inner(core));
  }

  const withExclusion =
    spec.exclude === undefined || quotedExclude === null
      ? base
      : `${base} AND ${exclusionFor(style.column(spec.exclude.field), quotedExclude)}`;

  let withTown = withExclusion;
  if (spec.cityField !== undefined) {
    if (key.town === '') return null;
    const town = quote(style, key.town);
    if (town === null) return null;
    withTown = `${withExclusion} AND UPPER(${style.column(spec.cityField)}) = ${town}`;
  }

  if (spec.zipField === undefined) return withTown;
  const zip = quote(style, key.zip);
  if (zip === null) return null;
  return `${withTown} AND ${style.column(spec.zipField)} = ${zip}`;
}

// Null when quoting refuses the exclusion value or the spec's city.
export function buildSampleWhere(spec: SourceSpec, style: FilterStyle = BARE_STYLE): string | null {
  const exclusion = buildExclusionClause(spec, style);
  if (exclusion === null) return null;
  if (spec.cityField === undefined) return exclusion;
  if (spec.locality.city === undefined) return null;
  const city = quote(style, asciiUpper(spec.locality.city));
  if (city === null) return null;
  return `${exclusion} AND UPPER(${style.column(spec.cityField)}) = ${city}`;
}

// Always true when the spec declares no exclusion. Null only when quoting refuses the value.
export function buildExclusionClause(
  spec: SourceSpec,
  style: FilterStyle = BARE_STYLE,
): string | null {
  if (spec.exclude === undefined) return MATCH_ALL;
  const quoted = quote(style, spec.exclude.value);
  return quoted === null ? null : exclusionFor(style.column(spec.exclude.field), quoted);
}