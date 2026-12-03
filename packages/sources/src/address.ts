import type { GeocoderMatch, SourceSpec } from './types.js';

// The reader's answer for text it cannot read. It is a symbol so it can never equal a suffix string or null.
export const UNREADABLE: unique symbol = Symbol('UNREADABLE');

export type SuffixReading = string | null | typeof UNREADABLE;

export interface HomeKey {
  houseNumber: string;
  // Suffix after the house number in the matched line, from readSuffix. Null when there is none, a string when
  // there is one, UNREADABLE when the text could not be read.
  suffix: SuffixReading;
  // The matched line's first token as written, for a whole-line filter. When absent, houseNumber is used.
  firstToken?: string;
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

const DIRECTION_LETTERS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']);

const FRACTION_CHARACTERS = /[\d/\u00bc-\u00be\u2150-\u215f\u2189]/;
const ORDINAL = /^\d+(?:ST|ND|RD|TH)$/;

// Letters joined to the house number read as a suffix only when they are one or two letters and not a direction.
// A longer run such as "REAR" is a word, not a suffix, so it is unreadable.
function readJoinedLetters(letters: string): SuffixReading {
  const upper = asciiUpper(letters);
  if (upper.length > 2 || DIRECTION_LETTERS.has(upper)) return UNREADABLE;
  return upper;
}

// The one reader of a fraction or letter suffix on the house number, for the matched line and for every row, so
// both sides read the same value (C7). Only the whole token after the number decides whether it is a direction:
// "N" before a street name is not a suffix. Text it cannot read is UNREADABLE, never null: a caller that took
// unreadable text for "no suffix" would keep a row that may be another home. Known limit: a street word of two or
// more letters after the number (such as REAR) reads as no suffix, because it cannot be told from a suffix word.
export function readSuffix(addressLine: string): SuffixReading {
  const tokens = addressLine.split(/\s+/).filter((t) => t.length > 0);
  const first = tokens[0];
  if (first === undefined) return null;
  if (!/^\d/.test(first)) return null;
  if (!/^\d+$/.test(first)) {
    const joined = /^\d+-?([A-Za-z]+)$/.exec(first);
    return joined === null ? UNREADABLE : readJoinedLetters(joined[1] as string);
  }
  const second = tokens[1];
  if (second === undefined) return null;
  if (/^\d+\/\d+$/.test(second)) return second;
  if (/^[A-Za-z]$/.test(second)) {
    const letter = asciiUpper(second);
    return DIRECTION_LETTERS.has(letter) ? null : letter;
  }
  if (ORDINAL.test(asciiUpper(second))) return null;
  return FRACTION_CHARACTERS.test(second) ? UNREADABLE : null;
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

  const tokens = match.matchedAddress.split(/\s+/).filter((t) => t.length > 0);
  const firstToken = tokens[0];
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

  // A number joined to a suffix gives its digits only, so a split filter asks for the same house number as for a plain one.
  const digits = /^\d+/.exec(firstToken);
  const houseNumber = digits === null ? firstToken : digits[0];
  // Only the street line is read. On the whole line, a one-letter street with no street type ends in a comma, so the
  // letter reads as no suffix, while the city's row for the same home reads the letter, and the home's own row is dropped.
  const streetLine = match.matchedAddress.split(',')[0] ?? '';
  return { houseNumber, firstToken, suffix: readSuffix(streetLine), streetPart: parts.join(' '), zip: components.zip, town };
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
