// Covers the order and repeatability of a successful field list, for each dialect, against scripted replies.
// Does not cover invalid replies, the size cap, request text, the CKAN prefix merge, or any live city server.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_FIELD_COUNT, queryFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

const detroit = specOf('detroit');
const nys = specOf('nys');
// Without an address table the CKAN read is a single reply and names carry no prefix.
const pittsburgh: SourceSpec = { ...specOf('pittsburgh') };
delete pittsburgh.addressTable;

interface Entry {
  name: string;
  type: string;
}

const dialects: Array<[string, SourceSpec, (e: Entry) => unknown, (list: unknown[]) => unknown]> = [
  ['arcgis', detroit, (e) => ({ name: e.name, type: e.type }), (fields) => ({ fields })],
  ['socrata', nys, (e) => ({ fieldName: e.name, dataTypeName: e.type }), (columns) => ({ columns })],
  [
    'ckan',
    pittsburgh,
    (e) => ({ id: e.name, type: e.type }),
    (fields) => ({ success: true, result: { fields } }),
  ],
];

// Characters that sit on both sides of the UTF-16 surrogate range, so code-point order differs from code-unit order.
const nameChar = fc.constantFrom('a', 'B', '_', '0', 'é', '\uFF21', '\u{1F4A7}', '\u{10000}');
const fieldName = fc.string({ unit: nameChar, minLength: 1, maxLength: 6 });
const entries = fc.uniqueArray(
  fc.record({ name: fieldName, type: fc.constantFrom('text', 'number', 'esriFieldTypeString', 'int') }),
  { selector: (e) => e.name, minLength: 0, maxLength: 40 },
);

function byCodePoint(a: string, b: string): number {
  const x = Array.from(a, (c) => c.codePointAt(0) as number);
  const y = Array.from(b, (c) => c.codePointAt(0) as number);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  }
  return x.length - y.length;
}

// Feature: city-as-data, Property 31: The field list, when it succeeds, is always sorted by name and repeatable
describe('Property 31: the field list is sorted by name and repeatable', () => {
  it('is below the cap the generator can reach', () => {
    expect(MAX_FIELD_COUNT).toBeGreaterThanOrEqual(40);
  });

  it.each(dialects)(
    '%s: any valid list comes back sorted in code-point order, and a second call is identical',
    async (_name, spec, entryOf, wrap) => {
      await fc.assert(
        fc.asyncProperty(entries, async (list) => {
          const fake = createFakeFetch(() => ({ json: wrap(list.map(entryOf)) }));
          const first = await queryFieldList(spec, { fetch: fake.fetch });
          const second = await queryFieldList(spec, { fetch: fake.fetch });

          expect(first.kind).toBe('fields');
          if (first.kind !== 'fields') return;
          const expected = [...list].sort((a, b) => byCodePoint(a.name, b.name));
          expect(first.fields).toEqual(expected);
          expect(second).toEqual(first);
        }),
        { numRuns: RUNS_HEAVY },
      );
    },
  );
});
