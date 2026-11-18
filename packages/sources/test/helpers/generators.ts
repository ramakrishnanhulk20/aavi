// fast-check arbitraries shared by the property tests.
// Street text with a house number is always built here at run time and never stored in a file.
import fc from 'fast-check';
import type { Class, Part, SourceSpec } from '../../src/types.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
/** The Quoting_Function's allowed alphabet: letters, digits, space, apostrophe, hyphen, period, slash. */
export const ALLOWED_CHARS: readonly string[] = [...(LETTERS + DIGITS + " '.-/")];

/** Characters the Quoting_Function must refuse, including look-alike quotation marks and a newline. */
export const FORBIDDEN_CHARS: readonly string[] = [
  '%', '_', '[', ']', '^', '\\', '"', '`', ';', '(', ')', '=', ',', '\n', '\r', '\t', '\0', '\u0007',
  '\u2018', '\u2019', '\u201C', '\u201D', '\u00A0', '\u0131', '\u017F', '\u212A',
];

const allowedChar = fc.constantFrom(...ALLOWED_CHARS);
/** Weighted towards the characters that break naive quoting. */
const quoteHeavyChar = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom("'", '-', '/', '.') },
  { weight: 5, arbitrary: allowedChar },
);

export const allowedText = (opts: { minLength?: number; maxLength?: number } = {}): fc.Arbitrary<string> =>
  fc.string({ unit: allowedChar, minLength: opts.minLength ?? 0, maxLength: opts.maxLength ?? 30 });

export const quoteHeavyText = (opts: { minLength?: number; maxLength?: number } = {}): fc.Arbitrary<string> =>
  fc.string({ unit: quoteHeavyChar, minLength: opts.minLength ?? 0, maxLength: opts.maxLength ?? 30 });

/** Text with at least one character outside the allowed set. */
export const forbiddenText: fc.Arbitrary<string> = fc
  .tuple(
    allowedText({ maxLength: 12 }),
    fc.oneof(fc.constantFrom(...FORBIDDEN_CHARS), fc.string({ unit: 'binary', minLength: 1, maxLength: 1 })),
    allowedText({ maxLength: 12 }),
  )
  .map(([head, bad, tail]) => head + bad + tail)
  .filter((s) => [...s].some((c) => !ALLOWED_CHARS.includes(c)));

/** A word with no space, so a join of words has no leading, trailing or doubled space. */
export const word: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(...[...(LETTERS + DIGITS)]),
  minLength: 1,
  maxLength: 12,
});

export const houseNumber: fc.Arbitrary<string> = fc.integer({ min: 1, max: 99999 }).map(String);
export const zipCode: fc.Arbitrary<string> = fc.stringMatching(/^[0-9]{5}$/);

/** A component the Geocoder may leave out, send empty, or fill. */
const optionalWord: fc.Arbitrary<string | undefined> = fc.oneof(
  fc.constant(undefined),
  fc.constant(''),
  word,
);

export interface AddressComponents {
  preQualifier?: string;
  preDirection?: string;
  preType?: string;
  streetName?: string;
  suffixType?: string;
  zip?: string;
  city?: string;
  state?: string;
}

export const addressComponents: fc.Arbitrary<AddressComponents & { streetName: string; zip: string }> = fc
  .record({
    preQualifier: optionalWord,
    preDirection: optionalWord,
    preType: optionalWord,
    streetName: word,
    suffixType: optionalWord,
    zip: zipCode,
  })
  .map((c) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(c)) if (v !== undefined) out[k] = v;
    return out as unknown as AddressComponents & { streetName: string; zip: string };
  });

export interface GeneratedMatch {
  matchedAddress: string;
  addressComponents: AddressComponents & { streetName: string; zip: string };
}

/** A Geocoder match whose matchedAddress agrees with its components. */
export const geocoderMatch: fc.Arbitrary<GeneratedMatch> = fc
  .tuple(houseNumber, addressComponents)
  .map(([number, c]) => {
    const street = [c.preQualifier, c.preDirection, c.preType, c.streetName, c.suffixType]
      .filter((p): p is string => typeof p === 'string' && p !== '')
      .join(' ');
    return {
      matchedAddress: `${number} ${street}, CITY, ST, ${c.zip}`,
      addressComponents: c,
    };
  });

/** The Geocoder's reply envelope, with 0 to `max` matches. */
export const geocoderReply = (max = 2): fc.Arbitrary<{ result: { addressMatches: GeneratedMatch[] } }> =>
  fc.array(geocoderMatch, { minLength: 0, maxLength: max }).map((addressMatches) => ({
    result: { addressMatches },
  }));

export const CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

/** One of the four Classes. */
export const classValue: fc.Arbitrary<Class> = fc.constantFrom(...CLASSES);

/** A Part_Map: raw values (whole trimmed text) to Classes. Keys are plain words, so none can collide with a prototype name. */
export const partMap = (opts: { minKeys?: number; maxKeys?: number } = {}): fc.Arbitrary<Record<string, Class>> =>
  fc
    .array(fc.tuple(word.map((w) => `k${w}`), classValue), {
      minLength: opts.minKeys ?? 0,
      maxLength: opts.maxKeys ?? 8,
    })
    .map((pairs) => Object.fromEntries(pairs) as Record<string, Class>);

/** A field name the spec validator accepts: letters and digits, one to 30 characters. */
export const fieldName: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(...[...(LETTERS + DIGITS + '_')]),
  minLength: 1,
  maxLength: 30,
});

/** One Part: `{ field, classMap }`. */
export const part = (opts: { minKeys?: number; maxKeys?: number } = {}): fc.Arbitrary<Part> =>
  fc.record({ field: fieldName, classMap: partMap(opts) });

/** The field names a Feed_Row is keyed by. `wholeLine` is always present. Each side may be absent. */
export type FieldNames = Pick<SourceSpec, 'addressField' | 'wholeLine' | 'utilitySide' | 'homeSide'>;

/**
 * Parts with distinct field names, so a row cannot have two parts share one key.
 * Each side is present or absent with equal chance.
 */
export const fieldNames: fc.Arbitrary<FieldNames> = fc
  .record({
    addressField: fieldName,
    wholeLine: part(),
    utilitySide: fc.option(part(), { nil: undefined }),
    homeSide: fc.option(part(), { nil: undefined }),
  })
  .filter((f) => {
    const names = [f.addressField, f.wholeLine.field, f.utilitySide?.field, f.homeSide?.field].filter(
      (n): n is string => n !== undefined,
    );
    return new Set(names).size === names.length;
  })
  .map((f) => {
    const out: FieldNames = { addressField: f.addressField, wholeLine: f.wholeLine };
    if (f.utilitySide !== undefined) out.utilitySide = f.utilitySide;
    if (f.homeSide !== undefined) out.homeSide = f.homeSide;
    return out;
  });

/** A whole Source_Spec in the three-Part shape, with none, one or both sides. */
export const sourceSpec: fc.Arbitrary<SourceSpec> = fieldNames.map((f) => ({
  key: 'testcity',
  name: 'Test City Water',
  publisherPage: 'https://example.org/lead',
  dialect: 'arcgis',
  endpoint: 'https://example.org/arcgis/rest/services/lead/FeatureServer/0',
  locality: { city: 'Testville', state: 'TS' },
  addressField: f.addressField,
  excludeField: 'EXCLUDE_FLAG',
  excludeValue: 'Y',
  wholeLine: f.wholeLine,
  ...(f.utilitySide ? { utilitySide: f.utilitySide } : {}),
  ...(f.homeSide ? { homeSide: f.homeSide } : {}),
}));

/** Raw values as a live Feed may send them: text, a number, or null. */
export const rawValue: fc.Arbitrary<string | number | null> = fc.oneof(
  fc.string({ maxLength: 20 }),
  fc.integer(),
  fc.constant(null),
);

/** A raw value for one Part: usually a key of its map, sometimes anything. */
const rawForPart = (p: Part): fc.Arbitrary<unknown> => {
  const keys = Object.keys(p.classMap);
  return keys.length === 0 ? rawValue : fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...keys) }, { weight: 1, arbitrary: rawValue });
};

/**
 * One Feed_Row: the attributes object, keyed by the spec's field names. It holds a value for the address
 * and for every declared Part, and no key for an undeclared side.
 */
export const feedRow = (
  fields: FieldNames,
  opts: { raw?: fc.Arbitrary<unknown> } = {},
): fc.Arbitrary<Record<string, unknown>> => {
  const entries: [string, fc.Arbitrary<unknown>][] = [
    [
      fields.addressField,
      fc.oneof(
        { weight: 8, arbitrary: fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`) },
        { weight: 1, arbitrary: fc.constant(null) },
        { weight: 1, arbitrary: fc.constant('') },
      ),
    ],
    [fields.wholeLine.field, opts.raw ?? rawForPart(fields.wholeLine)],
  ];
  if (fields.utilitySide) entries.push([fields.utilitySide.field, opts.raw ?? rawForPart(fields.utilitySide)]);
  if (fields.homeSide) entries.push([fields.homeSide.field, opts.raw ?? rawForPart(fields.homeSide)]);
  return fc
    .tuple(...entries.map(([, arb]) => arb))
    .map((values) => Object.fromEntries(entries.map(([name], i) => [name, values[i]])));
};

/** One Feed row shaped as an ArcGIS feature. */
export const candidateRow = (
  fields: FieldNames,
  opts: { raw?: fc.Arbitrary<unknown> } = {},
): fc.Arbitrary<{ attributes: Record<string, unknown> }> =>
  feedRow(fields, opts).map((attributes) => ({ attributes }));

/** A Feed reply with 0 to `max` rows. */
export const feedReply = (
  fields: FieldNames,
  max = 5,
): fc.Arbitrary<{ features: { attributes: Record<string, unknown> }[] }> =>
  fc.array(candidateRow(fields), { minLength: 0, maxLength: max }).map((features) => ({ features }));
/** Whitespace the classifier trims: space, tab, carriage return, line feed. */
export const trimmedWhitespace: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(' ', '\t', '\r', '\n'),
  maxLength: 6,
});
