// Row addresses for scripted lookups. Does not build the Geocoder reply or the row's other columns.
// The reader compares a row's suffix with the home's, so a row address must start with the home's own
// house number and suffix and carry its marker as a street word of two or more letters.
import { readSuffix, UNREADABLE } from '../../src/address.js';

// The home is read from its street line, the text before the first comma, as splitMatched reads it.
const streetLine = (matchedAddress: string): string => matchedAddress.split(',')[0] ?? '';

/** True when the matched line has a suffix reading, even "no suffix". An unreadable home keeps no row. */
export function homeIsReadable(matchedAddress: string): boolean {
  return readSuffix(streetLine(matchedAddress)) !== UNREADABLE;
}

/** The home's own house number, and its suffix when the suffix is a separate token. */
export function homePrefix(matchedAddress: string): string {
  const tokens = streetLine(matchedAddress).split(/\s+/).filter((t) => t.length > 0);
  const first = tokens[0] ?? '';
  const suffix = readSuffix(streetLine(matchedAddress));
  const separate = /^\d+$/.test(first) && typeof suffix === 'string' && tokens[1] !== undefined;
  return separate ? `${first} ${tokens[1]}` : first;
}

/** Letters only, so a marker never reads as a digit-bearing second token. 0 gives "A", 10 gives "BA". */
export function lettersFor(n: number): string {
  return [...String(n)].map((d) => String.fromCharCode(65 + Number(d))).join('');
}

/** A row address for the home, told apart from other rows by `marker`, which must be letters. */
export function rowLine(matchedAddress: string, marker: string): string {
  return `${homePrefix(matchedAddress)} ROWSTREET${marker}`;
}

/** The row address for row `index`. */
export const rowLineAt = (matchedAddress: string, index: number): string =>
  rowLine(matchedAddress, lettersFor(index));

/** Letters derived from any text, so a generated street word can seed a marker without digits. */
export const lettersOfText = (text: string): string =>
  [...text].map((c) => String.fromCharCode(65 + (c.codePointAt(0)! % 26))).join('');

/** For a split spec: the street column for row `index`, led by the home's suffix token when it has one. */
export function rowStreetAt(matchedAddress: string, index: number): string {
  const line = rowLineAt(matchedAddress, index);
  return line.slice(line.indexOf(' ') + 1);
}
