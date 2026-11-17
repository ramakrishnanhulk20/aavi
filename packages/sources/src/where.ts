import { asciiUpper } from './address.js';
import type { HomeKey } from './address.js';
import { quoteLiteral } from './quote.js';
import type { SourceSpec } from './types.js';

// Built only from the Geocoder's parts and the spec, never from the typed text,
// so the filter can only narrow the candidates (the exact match is decided later).
// Returns null when quoting refuses a value: no clause exists, so no query runs.
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null {
  const quotedKey = quoteLiteral(asciiUpper(`${key.houseNumber} ${key.streetPart}`));
  const quotedExclude = quoteLiteral(spec.excludeValue);
  if (quotedKey === null || quotedExclude === null) return null;

  // The one wildcard is added here, after quoting accepted the value. The quoted
  // literal always ends in a single closing quote, so dropping it and writing
  // "%'" puts the % last inside the literal. quoteLiteral never adds a wildcard.
  const likePattern = quotedKey.slice(0, -1) + "%'";

  return (
    `UPPER(${spec.addressField}) LIKE ${likePattern}` +
    ` AND (${spec.excludeField} IS NULL OR ${spec.excludeField} <> ${quotedExclude})`
  );
}

export function buildExclusionClause(spec: SourceSpec): string | null {
  const quoted = quoteLiteral(spec.excludeValue);
  return quoted === null ? null : `(${spec.excludeField} IS NULL OR ${spec.excludeField} <> ${quoted})`;
}
