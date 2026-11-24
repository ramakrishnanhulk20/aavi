// fast-check arbitraries shared by the property tests.
// Street text with a house number is always built here at run time and never stored in a file.
import fc from 'fast-check';
import type { Class, Part, Side, SourceSpec } from '../../src/types.js';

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
}).filter((name) => name !== 'n' && name !== 'N');

/** One Part: `{ field, classMap }`. */
export const part = (opts: { minKeys?: number; maxKeys?: number } = {}): fc.Arbitrary<Part> =>
  fc.record({ field: fieldName, classMap: partMap(opts) });

/** What one slot of a spec can hold in the option lists: nothing declared, or a part that reads this class. */
export type PartOption = 'absent' | Class;

/** The five whole-line options. */
export const WHOLE_LINE_OPTIONS: readonly PartOption[] = ['absent', 'lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
/** The five options for one side's official part. */
export const OFFICIAL_OPTIONS: readonly PartOption[] = ['absent', 'lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
/** The five options for one side's raise-only part. */
export const RAISE_ONLY_OPTIONS: readonly PartOption[] = ['absent', 'lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

/** The raw value that reads each class under `partForOption`'s map. */
export const OPTION_RAW: Readonly<Record<Class, string>> = {
  lead: 'L',
  'galvanized-requiring-replacement': 'G',
  unknown: 'U',
  'non-lead': 'N',
};

/** A Part whose map reads every raw value in `OPTION_RAW`, or undefined for `absent`. */
export const partForOption = (field: string, option: PartOption): Part | undefined =>
  option === 'absent'
    ? undefined
    : {
        field,
        classMap: {
          L: 'lead',
          G: 'galvanized-requiring-replacement',
          U: 'unknown',
          N: 'non-lead',
        },
      };

/** A field name the spec validator accepts: a letter first, then letters, digits and underscore. */
export const specFieldName: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...[...LETTERS]),
    fc.string({ unit: fc.constantFrom(...[...(LETTERS + DIGITS + '_')]), minLength: 0, maxLength: 20 }),
  )
  .map(([head, tail]) => head + tail)
  .filter((name) => name !== 'n' && name !== 'N');

/** The fields of a spec that a Feed_Row is keyed by. */
export type FieldNames = Pick<SourceSpec, 'addressField' | 'wholeLine' | 'utilitySide' | 'homeSide' | 'asOf'>;

/** Every declared Part of a spec, in the validator's order. */
const declaredPartsOf = (f: Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>): Part[] => [
  ...(f.wholeLine ? [f.wholeLine] : []),
  ...(f.utilitySide?.official ? [f.utilitySide.official] : []),
  ...(f.utilitySide?.raiseOnly ?? []),
  ...(f.homeSide?.official ? [f.homeSide.official] : []),
  ...(f.homeSide?.raiseOnly ?? []),
];

/** The shape of one side before names are drawn: official or not, and how many raise-only parts (0 to 3). */
interface SideShape {
  official: boolean;
  raise: number;
}

/** A side that is absent, or has an official part, raise-only parts, or both. */
const sideShape = (needsOfficial: boolean): fc.Arbitrary<SideShape | undefined> =>
  needsOfficial
    ? fc.record({ official: fc.constant(true), raise: fc.integer({ min: 0, max: 3 }) })
    : fc
        .record({ official: fc.boolean(), raise: fc.integer({ min: 0, max: 3 }) })
        .map((s) => (s.official || s.raise > 0 ? s : undefined));

const asOfShape = fc.constantFrom<'none' | 'row-field' | 'layer-edit'>('none', 'row-field', 'layer-edit');

/** Four lower-case letters or digits, a hyphen, four more. Built at run time. */
export const socrataId: fc.Arbitrary<string> = fc
  .string({ unit: fc.constantFrom(...[...('abcdefghijklmnopqrstuvwxyz' + DIGITS)]), minLength: 8, maxLength: 8 })
  .map((s) => `${s.slice(0, 4)}-${s.slice(4)}`);

/** A lower-case host such as `data.abc.example`, built at run time. */
export const ckanHost: fc.Arbitrary<string> = fc
  .array(
    fc
      .tuple(
        fc.constantFrom(...[...'abcdefghijklmnopqrstuvwxyz']),
        fc.string({ unit: fc.constantFrom(...[...('abcdefghijklmnopqrstuvwxyz' + DIGITS)]), minLength: 0, maxLength: 8 }),
      )
      .map(([head, tail]) => head + tail),
    { minLength: 1, maxLength: 3 },
  )
  .map((labels) => `${labels.join('.')}.example`);

/** The one reviewed CKAN endpoint form for a host. */
export const ckanEndpointFor = (host: string): string => `https://${host}/api/3/action/datastore_search_sql`;

/** A lower-case UUID, built at run time. */
export const resourceId: fc.Arbitrary<string> = fc.uuid().map((id) => id.toLowerCase());

/**
 * How far a generated spec may go beyond the arcgis-cities schema.
 * basic: arcgis only. extended: arcgis or socrata, zipField, groupTimeoutMs.
 * wide: all three dialects, the split pattern and an address table. ckan: wide, ckan only.
 */
type SpecMode = 'basic' | 'extended' | 'wide' | 'ckan';

/** A whole spec in the new schema, valid by the validator's rules. All field names are distinct. */
const buildSourceSpec = (mode: SpecMode): fc.Arbitrary<SourceSpec> => {
  const extended = mode !== 'basic';
  const wide = mode === 'wide' || mode === 'ckan';
  return fc
  .record({
    socrata: extended ? fc.boolean() : fc.constant(false),
    ckan: mode === 'ckan' ? fc.constant(true) : wide ? fc.boolean() : fc.constant(false),
    host: ckanHost,
    leadResource: resourceId,
    hasTable: wide ? fc.boolean() : fc.constant(false),
    tableResource: resourceId,
    tableKey: specFieldName,
    tableLeadKey: specFieldName,
    hasZip: extended ? fc.boolean() : fc.constant(false),
    dropCity: extended ? fc.boolean() : fc.constant(false),
    groupTimeoutMs: extended ? fc.option(fc.integer({ min: 1000, max: 120000 }), { nil: undefined }) : fc.constant(undefined),
    socrataId,
    hasWhole: fc.boolean(),
    hasExclude: fc.boolean(),
    asOfKind: asOfShape,
    pattern: wide
      ? fc.constantFrom<'prefix' | 'spaced' | 'split'>('prefix', 'spaced', 'split')
      : fc.constantFrom<'prefix' | 'spaced' | 'split'>('prefix', 'spaced'),
    hasCity: fc.boolean(),
    timeoutMs: fc.option(fc.integer({ min: 1000, max: 30000 }), { nil: undefined }),
  })
  .chain((top) =>
    fc
      .record({
        utility: sideShape(!top.hasWhole),
        home: sideShape(!top.hasWhole),
      })
      .chain((sides) => {
        const partCount =
          (top.hasWhole ? 1 : 0) +
          [sides.utility, sides.home].reduce((n, s) => n + (s ? (s.official ? 1 : 0) + s.raise : 0), 0);
        const nameCount = 1 + (top.hasExclude ? 1 : 0) + (top.asOfKind === 'row-field' ? 1 : 0) + (top.hasCity ? 1 : 0) + (top.hasZip ? 1 : 0) + (top.pattern === 'split' ? 1 : 0) + partCount;
        return fc
          .record({
            names: fc.uniqueArray(specFieldName, { minLength: nameCount, maxLength: nameCount }),
            maps: fc.array(partMap(), { minLength: partCount, maxLength: partCount }),
            excludeValue: allowedText({ minLength: 1, maxLength: 12 }),
          })
          .map(({ names, maps, excludeValue }) => {
            const queue = [...names];
            const maps2 = [...maps];
            const nextPart = (): Part => ({ field: queue.shift() as string, classMap: maps2.shift() as Record<string, Class> });
            const addressField = queue.shift() as string;
            const exclude = top.hasExclude ? { field: queue.shift() as string, value: excludeValue } : undefined;
            const asOf: SourceSpec['asOf'] =
              top.asOfKind === 'row-field'
                ? { kind: 'row-field', field: queue.shift() as string }
                : { kind: top.asOfKind };
            const cityField = top.hasCity ? (queue.shift() as string) : undefined;
            const zipField = top.hasZip ? (queue.shift() as string) : undefined;
            const houseNumberField = top.pattern === 'split' ? (queue.shift() as string) : undefined;
            const wholeLine = top.hasWhole ? nextPart() : undefined;
            const buildSide = (s: SideShape | undefined): Side | undefined => {
              if (!s) return undefined;
              const side: Side = {};
              if (s.official) side.official = nextPart();
              if (s.raise > 0) side.raiseOnly = Array.from({ length: s.raise }, nextPart);
              return side;
            };
            const utilitySide = buildSide(sides.utility);
            const homeSide = buildSide(sides.home);
            const spec: SourceSpec = {
              key: 'testcity',
              name: 'Test City Water',
              publisherPage: 'https://example.org/lead',
              dialect: top.ckan ? 'ckan' : top.socrata ? 'socrata' : 'arcgis',
              endpoint: top.ckan
                ? ckanEndpointFor(top.host)
                : top.socrata
                  ? `https://data.example.org/resource/${top.socrataId}.json`
                  : 'https://example.org/arcgis/rest/services/lead/FeatureServer/0',
              ...(top.ckan ? { resource: top.leadResource } : {}),
              ...(top.ckan && top.hasTable
                ? { addressTable: { resource: top.tableResource, key: top.tableKey, leadKey: top.tableLeadKey } }
                : {}),
              ...(houseNumberField !== undefined ? { houseNumberField } : {}),
              locality: top.dropCity && top.hasZip ? { state: 'TS' } : { city: 'Testville', state: 'TS' },
              addressField,
              addressPattern: top.pattern,
              asOf,
              ...(cityField !== undefined ? { cityField } : {}),
              ...(zipField !== undefined ? { zipField } : {}),
              ...(top.groupTimeoutMs !== undefined ? { groupTimeoutMs: top.groupTimeoutMs } : {}),
              ...(top.timeoutMs !== undefined ? { timeoutMs: top.timeoutMs } : {}),
              ...(exclude ? { exclude } : {}),
              ...(wholeLine ? { wholeLine } : {}),
              ...(utilitySide ? { utilitySide } : {}),
              ...(homeSide ? { homeSide } : {}),
            };
            return spec;
          });
      }),
  );
};

export const sourceSpec: fc.Arbitrary<SourceSpec> = buildSourceSpec('basic');

/** Specs of either dialect, with optional zipField, groupTimeoutMs and no locality.city. */
export const extendedSourceSpec: fc.Arbitrary<SourceSpec> = buildSourceSpec('extended');

/** Specs of all three dialects, with the split pattern and, for ckan, an optional address table. */
export const wideSourceSpec: fc.Arbitrary<SourceSpec> = buildSourceSpec('wide');

/** Ckan specs only, for the validator, token and timeout tests. */
export const ckanSourceSpec: fc.Arbitrary<SourceSpec> = buildSourceSpec('ckan');

/** Just the field-bearing parts of a generated spec, for row builders. */
export const fieldNames: fc.Arbitrary<FieldNames> = sourceSpec.map((s) => {
  const out: FieldNames = { addressField: s.addressField, asOf: s.asOf };
  if (s.wholeLine) out.wholeLine = s.wholeLine;
  if (s.utilitySide) out.utilitySide = s.utilitySide;
  if (s.homeSide) out.homeSide = s.homeSide;
  return out;
});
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
 * and for every declared Part, and no key for an undeclared side. A row-field date gets a value too.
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
  ];
  for (const p of declaredPartsOf(fields)) entries.push([p.field, opts.raw ?? rawForPart(p)]);
  if (fields.asOf.kind === 'row-field') {
    entries.push([fields.asOf.field, fc.oneof(fc.integer({ min: 946684800000, max: 4102444800000 }), rawValue)]);
  }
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
