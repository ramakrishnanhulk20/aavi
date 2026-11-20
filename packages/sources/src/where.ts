import { asciiUpper } from './address.js';
import type { HomeKey } from './address.js';
import { quoteLiteral } from './quote.js';
import type { SourceSpec } from './types.js';

// The quoted literal always starts and ends with one quote, so the text between them is the escaped value.
function inner(quoted: string): string {
  return quoted.slice(1, -1);
}

function exclusionFor(field: string, quotedValue: string): string {
  return `(${field} IS NULL OR ${field} <> ${quotedValue})`;
}

// Built only from the Geocoder's parts and the spec, never from the typed text,
// so the filter can only narrow the candidates (the exact match is decided later).
// Returns null when quoting refuses a value: no clause exists, so no query runs.
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null {
  const number = quoteLiteral(asciiUpper(key.houseNumber));
  const street = quoteLiteral(asciiUpper(key.streetPart));
  if (number === null || street === null) return null;

  let quotedExclude: string | null = null;
  if (spec.exclude !== undefined) {
    quotedExclude = quoteLiteral(spec.exclude.value);
    if (quotedExclude === null) return null;
  }

  // Every % is written here, after quoteLiteral accepted the text. quoteLiteral refuses % and _.
  const middle = spec.addressPattern === 'spaced' ? ' %' : ' ';
  const pattern = `'${inner(number)}${middle}${inner(street)}%'`;
  const base = `UPPER(${spec.addressField}) LIKE ${pattern}`;

  const withExclusion =
    spec.exclude === undefined || quotedExclude === null
      ? base
      : `${base} AND ${exclusionFor(spec.exclude.field, quotedExclude)}`;

  if (spec.cityField === undefined) return withExclusion;
  if (key.town === '') return null;
  const town = quoteLiteral(key.town);
  if (town === null) return null;
  return `${withExclusion} AND UPPER(${spec.cityField}) = ${town}`;
}

// Null when quoting refuses the exclusion value or the spec's city.
export function buildSampleWhere(spec: SourceSpec): string | null {
  const exclusion = buildExclusionClause(spec);
  if (exclusion === null) return null;
  if (spec.cityField === undefined) return exclusion;
  const city = quoteLiteral(asciiUpper(spec.locality.city));
  if (city === null) return null;
  return `${exclusion} AND UPPER(${spec.cityField}) = ${city}`;
}

// Always true when the spec declares no exclusion. Null only when quoting refuses the value.
export function buildExclusionClause(spec: SourceSpec): string | null {
  if (spec.exclude === undefined) return '1=1';
  const quoted = quoteLiteral(spec.exclude.value);
  return quoted === null ? null : exclusionFor(spec.exclude.field, quoted);
}
