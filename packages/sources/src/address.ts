import type { GeocoderMatch } from './types.js';

export interface HomeKey {
  houseNumber: string;
  streetPart: string;
  zip: string;
}

// Maps only a-z. String.prototype.toUpperCase turns some non-ASCII characters
// (dotless i, long s) into ASCII letters, which would let a character that the
// quoting check refuses pass as an allowed one if upper-casing ran first.
export function asciiUpper(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    out += code >= 97 && code <= 122 ? String.fromCharCode(code - 32) : s[i];
  }
  return out;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

// The directional and street type are part of the street text because Detroit
// stores them in its address field, so a prefix without them finds no row.
// Values are used as the Geocoder gave them: any trimming here would make the
// Feed prefix differ from the text the Geocoder confirmed.
// Returns null when a required part is missing; the caller maps that to
// source-unavailable.
export function splitMatched(match: GeocoderMatch): HomeKey | null {
  const components = match?.addressComponents;
  if (typeof match?.matchedAddress !== 'string' || components === null || typeof components !== 'object') {
    return null;
  }

  const firstToken = match.matchedAddress.split(/\s+/).find((t) => t.length > 0);
  if (!nonEmptyString(firstToken)) return null;
  if (!nonEmptyString(components.streetName)) return null;
  if (!nonEmptyString(components.zip)) return null;

  const parts = [
    components.preQualifier,
    components.preDirection,
    components.preType,
    components.streetName,
  ].filter(nonEmptyString);

  return { houseNumber: firstToken, streetPart: parts.join(' '), zip: components.zip };
}
