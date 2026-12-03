// Does not cover the sample or exclusion builders, the other request kinds' SQL shape, or the reply readers.
// Every address, town and ZIP is generated at run time. No home address is stored in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { asciiUpper, splitMatched } from '../src/address.js';
import type { HomeKey } from '../src/address.js';
import { candidateUrl, filterStyle } from '../src/dialects/ckan.js';
import { filterStyleFor } from '../src/feed.js';
import { lookup } from '../src/lookup.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { buildCandidateWhere, BARE_STYLE } from '../src/where.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';
import {
  allowedText,
  ckanSourceSpec,
  houseNumber,
  specFieldName,
  wideSourceSpec,
  zipCode,
} from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { wholeWordClause } from './helpers/likeOracle.js';
import { readSql, sqlOf } from './helpers/sqlReader.js';

const ALLOWED = /^[A-Za-z0-9 '.\-/]*$/;
const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;
const escaped = (text: string): string => text.replaceAll("'", "''");

const hostile = fc.constantFrom(
  "O'Brien",
  "'",
  "''",
  '"',
  ';',
  '--',
  '/*',
  '*/',
  '%',
  '_',
  "' OR 1=1",
  "' OR 1=1 --",
  "'; DROP TABLE x; --",
  '\u2018',
  '\u2019',
  '\u201C',
  '\u201D',
  '\u02BC',
  '\n',
  '\\',
);

const hostileText = fc.oneof(
  hostile,
  allowedText({ maxLength: 12 }),
  fc.tuple(allowedText({ maxLength: 6 }), hostile, allowedText({ maxLength: 6 })).map(([a, b, c]) => a + b + c),
  fc.string({ maxLength: 12 }),
);

const plainText = allowedText({ minLength: 1, maxLength: 15 }).filter((t) => t.trim() !== '' && !t.includes('--'));

// What a CKAN filter refuses on top of quoteLiteral: two hyphens could start a SQL comment.
const refusedBy = (ckan: boolean) => (text: string): boolean => !ALLOWED.test(text) || (ckan && text.includes('--'));

const splitCkanSpec = ckanSourceSpec.filter((s) => s.addressPattern === 'split');
const splitBareSpec = wideSourceSpec.filter((s) => s.dialect !== 'ckan' && s.addressPattern === 'split');
const olderBareSpec = wideSourceSpec.filter((s) => s.addressPattern !== 'split');

const homeKey = (number: fc.Arbitrary<string>, street: fc.Arbitrary<string>, zip: fc.Arbitrary<string>, town: fc.Arbitrary<string>) =>
  fc.record({ houseNumber: number, suffix: fc.constant(null), streetPart: street, zip, town });

// A street built from parts: an optional direction word, one name word and an optional type. The name always holds a
// punctuation mark, so it is never a direction or a type, and the test knows the core word without calling the code.
const builtStreet = fc
  .record({
    direction: fc.option(fc.constantFrom('N', 'NORTH', 'SW'), { nil: undefined }),
    name: fc.stringMatching(/^[A-Z]{2,6}[.'-][A-Z]{1,5}$/),
    type: fc.option(fc.constantFrom('ST', 'AVE', 'COURT'), { nil: undefined }),
  })
  .map(({ direction, name, type }) => ({
    street: [direction, name, type].filter((w) => w !== undefined).join(' '),
    core: name,
  }));

const homeWithCore = (number: fc.Arbitrary<string>, zip: fc.Arbitrary<string>, town: fc.Arbitrary<string>) =>
  fc
    .tuple(number, builtStreet, zip, town)
    .map(([n, s, z, t]) => ({ key: { houseNumber: n, suffix: null, streetPart: s.street, zip: z, town: t } as HomeKey, core: s.core }));

// The filter for the prefix and spaced patterns, written out so the test does not lean on the code it checks.
function oraclePrefixSpaced(spec: SourceSpec, key: HomeKey, core: string): string | null {
  const refused = refusedBy(false);
  const number = asciiUpper(key.houseNumber);
  const street = asciiUpper(key.streetPart);
  if (refused(number) || refused(street) || refused(core)) return null;
  if (spec.exclude !== undefined && refused(spec.exclude.value)) return null;
  let text = wholeWordClause(spec.addressField, `${escaped(number)} `, escaped(core));
  if (spec.exclude !== undefined) {
    const f = spec.exclude.field;
    text += ` AND (${f} IS NULL OR ${f} <> ${quoted(spec.exclude.value)})`;
  }
  if (spec.cityField !== undefined) {
    if (key.town === '' || refused(key.town)) return null;
    text += ` AND UPPER(${spec.cityField}) = ${quoted(key.town)}`;
  }
  if (spec.zipField !== undefined) {
    if (refused(key.zip)) return null;
    text += ` AND ${spec.zipField} = ${quoted(key.zip)}`;
  }
  return text;
}

// The split filter, written out from the design with the dialect's column writer.
function oracleSplit(spec: SourceSpec, key: HomeKey, core: string, col: (f: string) => string, ckan: boolean): string | null {
  const refused = refusedBy(ckan);
  const number = asciiUpper(key.houseNumber);
  const street = asciiUpper(key.streetPart);
  if (spec.houseNumberField === undefined) return null;
  if (refused(number) || refused(street) || refused(core)) return null;
  if (spec.exclude !== undefined && refused(spec.exclude.value)) return null;
  let text = `${col(spec.houseNumberField)} = ${quoted(number)} AND ${wholeWordClause(col(spec.addressField), '', escaped(core))}`;
  if (spec.exclude !== undefined) {
    const f = col(spec.exclude.field);
    text += ` AND (${f} IS NULL OR ${f} <> ${quoted(spec.exclude.value)})`;
  }
  if (spec.cityField !== undefined) {
    if (key.town === '' || refused(key.town)) return null;
    text += ` AND UPPER(${col(spec.cityField)}) = ${quoted(key.town)}`;
  }
  if (spec.zipField !== undefined) {
    if (refused(key.zip)) return null;
    text += ` AND ${col(spec.zipField)} = ${quoted(key.zip)}`;
  }
  return text;
}

const FORBIDDEN_TOKENS = [';', '--', '/*', '*/'];

describe('the ckan column writer', () => {
  // Feature: ckan-pittsburgh, Property 4: Every ckan column is written with its table alias, quoted
  // **Validates: Requirements 2.8, 2.9, 4.1, 4.2, 7.2**
  it('Property 4: address-table fields get a., every other field gets l., and the older styles stay bare', () => {
    fc.assert(
      fc.property(ckanSourceSpec, specFieldName, (spec, other) => {
        const column = filterStyle(spec).column;
        const inAddressTable = new Set(
          [spec.addressField, spec.houseNumberField, spec.zipField, spec.cityField].filter((f): f is string => f !== undefined),
        );
        const fields = [
          spec.addressField,
          spec.houseNumberField,
          spec.zipField,
          spec.cityField,
          spec.exclude?.field,
          spec.wholeLine?.field,
          spec.utilitySide?.official?.field,
          spec.homeSide?.official?.field,
          ...(spec.utilitySide?.raiseOnly ?? []).map((p) => p.field),
          ...(spec.homeSide?.raiseOnly ?? []).map((p) => p.field),
          '_id',
          other,
        ].filter((f): f is string => f !== undefined);
        for (const field of fields) {
          const alias = spec.addressTable !== undefined && inAddressTable.has(field) ? 'a' : 'l';
          expect(column(field)).toBe(`${alias}."${field}"`);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 4: the arcgis and socrata styles return the bare name', () => {
    fc.assert(
      fc.property(
        wideSourceSpec.filter((s) => s.dialect !== 'ckan'),
        specFieldName,
        (spec, field) => {
          expect(filterStyleFor(spec).column(field)).toBe(field);
          expect(BARE_STYLE.column(field)).toBe(field);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('the split filter', () => {
  // Feature: ckan-pittsburgh, Property 5: The split filter has one fixed shape, and the older patterns keep theirs
  // **Validates: Requirements 7.1, 7.3, 7.6**
  it('Property 5: a ckan split filter is the fixed shape with aliased columns', () => {
    fc.assert(
      fc.property(splitCkanSpec, homeWithCore(allowedText({ maxLength: 12 }), zipCode, plainText), (spec, { key, core }) => {
        const style = filterStyle(spec);
        expect(buildCandidateWhere(spec, key, style)).toBe(oracleSplit(spec, key, core, style.column, true));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 5: the fixed shape on a plain accepted key has the expected text for every ckan spec', () => {
    fc.assert(
      fc.property(splitCkanSpec, houseNumber, builtStreet, zipCode, plainText, (spec, number, { street, core }, zip, town) => {
        const key: HomeKey = { houseNumber: number, suffix: null, streetPart: street, zip, town };
        const text = buildCandidateWhere(spec, key, filterStyle(spec));
        if (spec.exclude !== undefined && spec.exclude.value.includes('--')) {
          expect(text).toBeNull();
          return;
        }
        const col = filterStyle(spec).column;
        const start = `${col(spec.houseNumberField as string)} = '${number}' AND ${wholeWordClause(col(spec.addressField), '', escaped(core))}`;
        expect(text).not.toBeNull();
        expect((text as string).startsWith(start)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 5: a split filter with the bare style has the same shape with bare columns', () => {
    fc.assert(
      fc.property(splitBareSpec, homeWithCore(allowedText({ maxLength: 12 }), zipCode, plainText), (spec, { key, core }) => {
        expect(buildCandidateWhere(spec, key)).toBe(oracleSplit(spec, key, core, (f) => f, false));
        expect(buildCandidateWhere(spec, key, filterStyleFor(spec))).toBe(oracleSplit(spec, key, core, (f) => f, false));
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 5: prefix and spaced filters have the same written-out text', () => {
    fc.assert(
      fc.property(olderBareSpec, homeWithCore(allowedText({ maxLength: 12 }), zipCode, plainText), (spec, { key, core }) => {
        expect(buildCandidateWhere(spec, key)).toBe(oraclePrefixSpaced(spec, key, core));
        if (spec.dialect !== 'ckan') {
          expect(buildCandidateWhere(spec, key, filterStyleFor(spec))).toBe(oraclePrefixSpaced(spec, key, core));
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('visitor text in the SQL', () => {
  const placeholder: HomeKey = { houseNumber: '1', suffix: null, streetPart: 'X', zip: '1', town: 'T' };

  // Feature: ckan-pittsburgh, Property 6: Visitor text reaches the SQL only as a quoted value
  // **Validates: Requirements 4.7, 4.8, 7.4, 7.5**
  it('Property 6: the filter is null or keeps the skeleton of the placeholder filter, with no comment or statement token', () => {
    fc.assert(
      fc.property(ckanSourceSpec, homeKey(hostileText, hostileText, hostileText, hostileText), (spec, key) => {
        const style = filterStyle(spec);
        const fixed = buildCandidateWhere(spec, placeholder, style);
        const where = buildCandidateWhere(spec, key, style);

        const refused = refusedBy(true);
        const mustRefuse =
          spec.houseNumberField === undefined && spec.addressPattern === 'split'
            ? true
            : refused(asciiUpper(key.houseNumber)) ||
              refused(asciiUpper(key.streetPart)) ||
              (spec.exclude !== undefined && refused(spec.exclude.value)) ||
              (spec.cityField !== undefined && (key.town === '' || refused(key.town))) ||
              (spec.zipField !== undefined && refused(key.zip));
        if (mustRefuse) {
          expect(where).toBeNull();
          return;
        }
        expect(where).not.toBeNull();
        expect(fixed).not.toBeNull();
        expect(readSql(where as string).masked).toBe(readSql(fixed as string).masked);

        const sql = sqlOf(candidateUrl(spec, where as string, [spec.addressField], 6)) as string;
        for (const token of FORBIDDEN_TOKENS) {
          expect(where).not.toContain(token);
          expect(sql).not.toContain(token);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 6: lookup sends no Feed request when the filter is refused', async () => {
    const spec = specFor('pittsburgh') as SourceSpec;
    const feedHost = new URL(spec.endpoint).host;
    const refusers = fc.constantFrom('--', '%', '_', ';', '"', '/*', '*/', '\u2019', '\u201C', '\\', '\n');
    await fc.assert(
      fc.asyncProperty(
        houseNumber,
        fc.tuple(allowedText({ maxLength: 8 }), refusers, allowedText({ maxLength: 8 })).map(([a, b, c]) => a + b + c),
        zipCode,
        async (number, street, zip) => {
          const match = {
            matchedAddress: `${number} ${street}, TESTVILLE, PA, ${zip}`,
            addressComponents: { streetName: street, zip },
            geo: null,
            point: null,
          };
          const key = splitMatched(match) as HomeKey;
          expect(buildCandidateWhere(spec, key, filterStyleFor(spec))).toBeNull();

          const fake = createFakeFetch((url): Scripted | undefined => {
            if (url.host === 'geocoding.geo.census.gov') return { json: { result: { addressMatches: [match] } } };
            return undefined;
          });
          const result = await lookup(spec, match.matchedAddress, { fetch: fake.fetch });
          expect(result).toEqual({ state: 'no-exact-match' });
          expect(fake.urls.filter((u) => new URL(u).host === feedHost)).toHaveLength(0);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);
});
