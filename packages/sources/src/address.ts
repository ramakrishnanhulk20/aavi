import type { GeocoderMatch, SourceSpec } from './types.js';

export interface HomeKey {
  houseNumber: string;
  streetPart: string;
  zip: string;
  town: string;
}

export function trimEdges(text: string): string {
  const isEdge = (c: string): boolean => c === ' ' || c === '\t' || c === '\r' || c === '\n';
  let start = 0;
  let end = text.length;
  while (start < end && isEdge(text[start] as string)) start++;
  while (end > start && isEdge(text[end - 1] as string)) end--;
  return text.slice(start, end);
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

function foldLine(text: string): string {
  return asciiUpper(text).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

// The one comparison between what the visitor typed and the Geocoder's line.
// It has no street type or direction table: any such table would be a second
// matching rule, and a home could be answered for under a name the visitor
// never typed.
export function sameLine(typed: string, matched: string): boolean {
  return foldLine(typed) === foldLine(matched);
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

  const town = typeof components.city === 'string' ? asciiUpper(trimEdges(components.city)) : '';

  return { houseNumber: firstToken, streetPart: parts.join(' '), zip: components.zip, town };
}

// Lookup and the sample both build a row's address here, so the Geocoder sees
// the same text on both paths. Prefix and spaced values are returned untrimmed
// because that is what the confirm step accepted before split existed.
export function rowAddress(spec: SourceSpec, row: Readonly<Record<string, unknown>>): string | null {
  if (spec.addressPattern === 'split') {
    if (spec.houseNumberField === undefined) return null;
    const number = row[spec.houseNumberField];
    const street = row[spec.addressField];
    if (typeof number !== 'string' || typeof street !== 'string') return null;
    const trimmedNumber = trimEdges(number);
    const trimmedStreet = trimEdges(street);
    if (trimmedNumber === '' || trimmedStreet === '') return null;
    if (spec.fractionField === undefined) return `${trimmedNumber} ${trimmedStreet}`;
    const fraction = row[spec.fractionField];
    if (fraction === null || fraction === undefined) return `${trimmedNumber} ${trimmedStreet}`;
    // A fraction we cannot read as text could name another home, so the row has no usable address.
    if (typeof fraction !== 'string') return null;
    const trimmedFraction = trimEdges(fraction);
    if (trimmedFraction === '') return `${trimmedNumber} ${trimmedStreet}`;
    return `${trimmedNumber} ${trimmedFraction} ${trimmedStreet}`;
  }
  const address = row[spec.addressField];
  return nonEmptyString(address) ? address : null;
}
