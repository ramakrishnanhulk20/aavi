// fast-check arbitraries shared by the property tests.
// Street text with a house number is always built here at run time and never stored in a file.
import fc from 'fast-check';
import type { Class, Part, Side, SourceSpec } from '../../src/types.js';
import type { RowVerdict } from '../../src/confirm.js';
import type { MatchDiagnostics } from '../../src/lookup.js';
import {
  ADDRESS_SHAPES,
  DRAWN_VERDICTS,
  DRAW_FAILURE_REASONS,
  NON_ANSWER_STATES,
  ROUTES,
  emptyCounts,
  withVerdict,
} from '../../scripts/accuracy.js';
import type { CityCounts, DrawFailureReason, Route } from '../../scripts/accuracy.js';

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

/** Street text of one or more characters. A lone letter such as "K" is a real street and must be generated. */
const streetWord: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(...[...(LETTERS + DIGITS)]),
  minLength: 1,
  maxLength: 12,
});

/** A component the Geocoder may leave out, send empty, or fill. */
const optionalWord: fc.Arbitrary<string | undefined> = fc.oneof(
  fc.constant(undefined),
  fc.constant(''),
  streetWord,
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
    streetName: streetWord,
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

const buildingText = fc
  .string({ unit: fc.constantFrom(...(LETTERS + '0123456789 ,.').split('')), minLength: 0, maxLength: 30 })
  .chain((rest) => fc.constantFrom(...LETTERS.split('')).map((first) => first + rest));

/** A building that passes the validator: one to six digits, then three non-empty printable ASCII texts. */
export const testBuildingArb: fc.Arbitrary<SourceSpec['testBuilding']> = fc.record({
  number: fc.stringMatching(/^[0-9]{1,6}$/),
  typedStreet: buildingText,
  word: buildingText,
  tail: buildingText,
});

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
            order: fc.integer({ min: 1, max: 9999 }),
            testBuilding: testBuildingArb,
          })
          .map(({ names, maps, excludeValue, order, testBuilding }) => {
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
              order,
              testBuilding,
              fieldsHash: '0'.repeat(64),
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
              locality: top.dropCity && top.hasZip
                ? { state: 'TS', stateFips: '99', placeGeoids: ['9900001'] }
                : { city: 'Testville', state: 'TS', stateFips: '99', placeGeoids: ['9900001'] },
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

/** A Row_Id as the matcher holds it: text of a whole number, or a Socrata-style row id. */
export const rowId: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.nat({ max: 2_000_000_000 }).map(String) },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.nat({ max: 1_679_615 }), fc.nat({ max: 1_679_615 }))
      .map(([a, b]) => `row-${a.toString(36).padStart(4, '0')}.${b.toString(36).padStart(4, '0')}~0000`),
  },
);

/** The Geocoder matches behind a Choice list: 0 to 25 matches, drawn from a small pool so exact duplicates occur. */
export const choiceMatches: fc.Arbitrary<GeneratedMatch[]> = fc
  .uniqueArray(geocoderMatch, { minLength: 1, maxLength: 12, selector: (m) => m.matchedAddress })
  .chain((pool) => fc.array(fc.constantFrom(...pool), { minLength: 0, maxLength: 25 }));

/** The matchedAddress texts of a Choice list, in Geocoder order, duplicates kept. */
export const choiceList: fc.Arbitrary<string[]> = choiceMatches.map((ms) => ms.map((m) => m.matchedAddress));

/** What a typed address may carry besides number and street. Each flag is drawn on its own. */
export interface AddressTextShape {
  directional: boolean;
  fraction: boolean;
  letterSuffix: boolean;
  unitWord: boolean;
  range: boolean;
  zeroNumber: boolean;
}

const UNIT_WORDS = ['APT', 'UNIT', 'STE', 'FL', 'BLDG'] as const;
const DIRECTIONALS = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'] as const;
const STREET_TYPES = ['ST', 'AVE', 'RD', 'DR', 'LN', 'BLVD'] as const;

/** Typed street text built at run time. The flags say which of the odd parts are present. */
export const addressText: fc.Arbitrary<{ text: string; shape: AddressTextShape }> = fc
  .record({
    shape: fc.record({
      directional: fc.boolean(),
      fraction: fc.boolean(),
      letterSuffix: fc.boolean(),
      unitWord: fc.boolean(),
      range: fc.boolean(),
      zeroNumber: fc.boolean(),
    }),
    number: fc.integer({ min: 1, max: 9999 }),
    rangeEnd: fc.integer({ min: 1, max: 99 }),
    letter: fc.constantFrom(...'ABCDEFGH'),
    direction: fc.constantFrom(...DIRECTIONALS),
    street: word.map((w) => `M${w}`),
    type: fc.constantFrom(...STREET_TYPES),
    unit: fc.constantFrom(...UNIT_WORDS),
    unitNumber: fc.integer({ min: 1, max: 999 }),
  })
  .map((r) => {
    const base = r.shape.zeroNumber ? 0 : r.number;
    let number = String(base);
    if (r.shape.range) number += `-${base + r.rangeEnd}`;
    if (r.shape.letterSuffix) number += r.letter;
    if (r.shape.fraction) number += ' 1/2';
    const parts = [number];
    if (r.shape.directional) parts.push(r.direction);
    parts.push(r.street, r.type);
    if (r.shape.unitWord) parts.push(r.unit, String(r.unitNumber));
    return { text: parts.join(' '), shape: r.shape };
  });

const TAIL_TOWNS = ['MARTOWN', 'LAKEVIEW', 'RIVERTON', 'HILLSIDE'] as const;

/** The parts of one address, so a test can fold them or change one word. Built at run time, never written as a line. */
const lineParts = fc.record({
  number: fc.integer({ min: 1, max: 9999 }),
  street: word.map((w) => `M${w}`),
  type: fc.constantFrom(...STREET_TYPES),
  town: fc.constantFrom(...TAIL_TOWNS),
  zip: zipCode,
});

type LineParts = { number: number; street: string; type: string; town: string; zip: string };

const geocoderLine = (p: LineParts): string => `${p.number} ${p.street} ${p.type}, ${p.town}, TS, ${p.zip}`.toUpperCase();

/** The same address as a visitor may type it: commas, case and white space differ, words do not. */
const foldedCopy = (line: string, mix: readonly boolean[], gap: string, commas: boolean): string => {
  const letters = [...line].map((c, i) => (mix[i % mix.length] ? c.toLowerCase() : c));
  const text = letters.join('');
  const withCommas = commas ? text : text.replace(/,/g, '');
  return ` ${withCommas.replace(/ /g, gap)} `;
};

/** What changes a word, letter or digit of the line, so the folded text can no longer match. */
const WORD_CHANGES = ['add-word', 'letter-after-number', 'digit', 'drop-type', 'swap-street'] as const;
type WordChange = (typeof WORD_CHANGES)[number];

const changedCopy = (p: LineParts, change: WordChange): string => {
  switch (change) {
    case 'add-word':
      return `${p.number} N ${p.street} ${p.type}, ${p.town}, TS, ${p.zip}`;
    case 'letter-after-number':
      return `${p.number}A ${p.street} ${p.type}, ${p.town}, TS, ${p.zip}`;
    case 'digit':
      return `${p.number}0 ${p.street} ${p.type}, ${p.town}, TS, ${p.zip}`;
    case 'drop-type':
      return `${p.number} ${p.street}, ${p.town}, TS, ${p.zip}`;
    case 'swap-street':
      return `${p.number} ${p.street}X ${p.type}, ${p.town}, TS, ${p.zip}`;
  }
};

export interface AddressTextPair {
  typed: string;
  matched: string;
  /** True when `typed` is a folded copy of `matched`. */
  folded: boolean;
}

/**
 * Pairs of address texts. Half are a folded copy of the Geocoder line (case, commas, white space).
 * The rest are a word-changed copy, so `sameLine` must say false for them.
 */
export const addressTextPair: fc.Arbitrary<AddressTextPair> = fc
  .record({
    parts: lineParts,
    folded: fc.boolean(),
    mix: fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
    gap: fc.constantFrom(' ', '  ', ' \t ', '   '),
    commas: fc.boolean(),
    change: fc.constantFrom(...WORD_CHANGES),
  })
  .map(({ parts, folded, mix, gap, commas, change }) => {
    const matched = geocoderLine(parts);
    return folded
      ? { typed: foldedCopy(matched, mix, gap, commas), matched, folded: true }
      : { typed: changedCopy(parts, change), matched, folded: false };
  });

export interface SingleMatchReply {
  typed: string;
  /** The Geocoder reply body, with one match. */
  reply: { result: { addressMatches: GeneratedMatch[] } };
  /** True when `matchedAddress` equals `typed` under `sameLine`. */
  same: boolean;
}

/** A single-match Geocoder reply whose matchedAddress either equals the typed text under `sameLine` or does not. */
export const singleMatchReply: fc.Arbitrary<SingleMatchReply> = addressTextPair.map((pair) => {
  const zip = /(\d{5})$/.exec(pair.matched)?.[1] ?? '00000';
  const match: GeneratedMatch = {
    matchedAddress: pair.matched,
    addressComponents: { streetName: 'X', zip },
  };
  return { typed: pair.typed, reply: { result: { addressMatches: [match] } }, same: pair.folded };
});

/** A Confirm_Result: one Geocoder line, no class, no record, no choicesCut. */
export const confirmResult: fc.Arbitrary<{ state: 'confirm-address'; choices: readonly [string] }> = lineParts.map(
  (p) => ({ state: 'confirm-address' as const, choices: [geocoderLine(p)] as const }),
);

/** One city's accuracy counts. The counts are independent, and the verdict is the real one for them. */
export const cityCounts: fc.Arbitrary<CityCounts> = fc
  .record({
    key: word,
    drawn: fc.nat({ max: 100 }),
    unresolved: fc.nat({ max: 100 }),
    answered: fc.nat({ max: 100 }),
    sameRecord: fc.nat({ max: 100 }),
    wrongRecord: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.nat({ max: 5 }) }),
    classSame: fc.nat({ max: 100 }),
    classMoreSevere: fc.nat({ max: 100 }),
    classMoreSevereMultiRecord: fc.nat({ max: 100 }),
    classLessSevere: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.nat({ max: 5 }) }),
    nonAnswers: fc.array(fc.nat({ max: 50 }), { minLength: NON_ANSWER_STATES.length, maxLength: NON_ANSWER_STATES.length }),
    visitorCouldNotPick: fc.nat({ max: 100 }),
    shapes: fc.array(fc.nat({ max: 50 }), { minLength: ADDRESS_SHAPES.length, maxLength: ADDRESS_SHAPES.length }),
    choicesZipOrTownOnly: fc.nat({ max: 100 }),
    choicesStreetDiffer: fc.nat({ max: 100 }),
    nearMissTried: fc.nat({ max: 50 }),
    nearMissMatched: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.nat({ max: 5 }) }),
    medianMs: fc.nat({ max: 60000 }),
  })
  .map((r) => {
    const { nonAnswers, shapes, key, ...plain } = r;
    const counts: CityCounts = {
      ...emptyCounts(key),
      ...plain,
      nonAnswerCounts: Object.fromEntries(NON_ANSWER_STATES.map((s, i) => [s, nonAnswers[i] as number])) as CityCounts['nonAnswerCounts'],
      refusalShapes: Object.fromEntries(ADDRESS_SHAPES.map((s, i) => [s, shapes[i] as number])) as CityCounts['refusalShapes'],
    };
    return withVerdict(counts);
  });

/** The eight Row_Verdict words, in the order the design lists them. */
export const ROW_VERDICT_WORDS: readonly RowVerdict[] = DRAWN_VERDICTS.filter(
  (v): v is RowVerdict => v !== 'not-a-candidate',
);

/** One of the eight Row_Verdict words. */
export const rowVerdict: fc.Arbitrary<RowVerdict> = fc.constantFrom(...ROW_VERDICT_WORDS);

/** What one draw of a sampled row gave: a row read, a named failure, or a position past the end of the layer. */
export type DrawStep =
  | { kind: 'row'; rowId: string }
  | { kind: 'failed'; reason: DrawFailureReason }
  | { kind: 'none' };

/** One draw outcome. Every DrawFailureReason and `none` are as likely as a row read, so a short run still meets each. */
export const drawStep: fc.Arbitrary<DrawStep> = fc.oneof(
  rowId.map((id): DrawStep => ({ kind: 'row', rowId: id })),
  fc.constantFrom(...DRAW_FAILURE_REASONS).map((reason): DrawStep => ({ kind: 'failed', reason })),
  fc.constant<DrawStep>({ kind: 'none' }),
);

/** A sequence of draw outcomes, in the order the accuracy command draws them. */
export const drawSequence = (opts: { minLength?: number; maxLength?: number } = {}): fc.Arbitrary<DrawStep[]> =>
  fc.array(drawStep, { minLength: opts.minLength ?? 0, maxLength: opts.maxLength ?? 30 });

/** Candidate address text, built at run time and never held as one string in a file. */
const candidateAddressText: fc.Arbitrary<string> = fc
  .tuple(fc.integer({ min: 1, max: 9999 }), word.map((w) => `M${w}`), fc.constantFrom(...STREET_TYPES))
  .map(([number, street, type]) => `${number} ${street} ${type}`);

const isKept = (v: RowVerdict): boolean => v === 'keep';
const isUnconfirmed = (v: RowVerdict): boolean => v.startsWith('unconfirmed-');

/**
 * Diagnostics whose counts agree with the candidate list. Row_Ids are distinct and every Row_Verdict word
 * can appear. `forceRowId` puts one candidate with that id in the list, at a drawn position.
 */
export const matchDiagnostics = (
  opts: { minCandidates?: number; maxCandidates?: number; forceRowId?: string } = {},
): fc.Arbitrary<MatchDiagnostics> => {
  const min = Math.max(opts.minCandidates ?? 0, opts.forceRowId === undefined ? 0 : 1);
  const max = Math.max(opts.maxCandidates ?? 8, min);
  return fc
    .record({
      ids: fc.uniqueArray(rowId, { minLength: min, maxLength: max }),
      verdicts: fc.array(rowVerdict, { minLength: max, maxLength: max }),
      texts: fc.array(candidateAddressText, { minLength: max, maxLength: max }),
      at: fc.nat({ max: Math.max(max - 1, 0) }),
    })
    .map(({ ids, verdicts, texts, at }) => {
      const list = [...ids];
      if (opts.forceRowId !== undefined) {
        const place = at % list.length;
        const other = list.filter((id, i) => i !== place && id !== opts.forceRowId);
        list.splice(0, list.length, ...other);
        list.splice(place % (other.length + 1), 0, opts.forceRowId);
      }
      const candidates = list.map((id, i) => ({
        rowId: id,
        verdict: verdicts[i] as RowVerdict,
        addressText: texts[i] as string,
      }));
      return {
        candidateCount: candidates.length,
        keptCount: candidates.filter((c) => isKept(c.verdict)).length,
        unconfirmedCount: candidates.filter((c) => isUnconfirmed(c.verdict)).length,
        candidates,
      };
    });
};

/** What the one extra read by Row_Id may give: a row, nothing, an unresolved row, an error, or a named failure. */
export type ExtraRead =
  | { kind: 'row' }
  | { kind: 'none' }
  | { kind: 'unresolved' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: DrawFailureReason };

export const extraRead: fc.Arbitrary<ExtraRead> = fc.oneof(
  fc.constant<ExtraRead>({ kind: 'row' }),
  fc.constant<ExtraRead>({ kind: 'none' }),
  fc.constant<ExtraRead>({ kind: 'unresolved' }),
  fc.constant<ExtraRead>({ kind: 'error' }),
  fc.constantFrom(...DRAW_FAILURE_REASONS).map((reason): ExtraRead => ({ kind: 'failed', reason })),
);

export interface GeneratedWrongRecord {
  route: Route;
  /** The Row_Id of the drawn row. It is among the candidates when `drawnInCandidates` is true. */
  drawnRowId: string;
  drawnInCandidates: boolean;
  diagnostics: MatchDiagnostics;
  extraRead: ExtraRead;
}

/** A Wrong_Record: a route, diagnostics that may or may not list the drawn row, and an outcome for the extra read. */
export const wrongRecord: fc.Arbitrary<GeneratedWrongRecord> = fc
  .record({
    route: fc.constantFrom(...ROUTES),
    drawnRowId: rowId,
    drawnInCandidates: fc.boolean(),
    read: extraRead,
  })
  .chain(({ route, drawnRowId, drawnInCandidates, read }) =>
    matchDiagnostics(drawnInCandidates ? { forceRowId: drawnRowId } : {}).map((raw) => {
      const candidates = drawnInCandidates ? raw.candidates : raw.candidates.filter((c) => c.rowId !== drawnRowId);
      return {
        route,
        drawnRowId,
        drawnInCandidates,
        diagnostics: {
          candidateCount: candidates.length,
          keptCount: candidates.filter((c) => isKept(c.verdict)).length,
          unconfirmedCount: candidates.filter((c) => isUnconfirmed(c.verdict)).length,
          candidates,
        },
        extraRead: read,
      };
    }),
  );
