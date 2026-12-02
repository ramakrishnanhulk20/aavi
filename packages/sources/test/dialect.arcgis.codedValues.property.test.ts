// Covers coded-value capture in the ArcGIS field-list read, through queryFieldList with scripted replies.
// Does not cover Socrata or CKAN, fingerprinting, the cache, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const detroit = specFor('detroit') as SourceSpec;

function byCodePoint(a: string, b: string): number {
  const x = Array.from(a, (c) => c.codePointAt(0) as number);
  const y = Array.from(b, (c) => c.codePointAt(0) as number);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  }
  return x.length - y.length;
}

async function read(fields: unknown[]) {
  const fake = createFakeFetch(() => ({ json: { fields } }));
  return queryFieldList(detroit, { fetch: fake.fetch });
}

const codeValue = fc.oneof(
  fc.string({ unit: fc.constantFrom('a', 'B', '_', '0', '9', 'é'), minLength: 1, maxLength: 5 }),
  fc.integer({ min: 0, max: 500 }),
);
const codedValues = fc.uniqueArray(codeValue, { selector: (c) => String(c), minLength: 1, maxLength: 12 });

// Feature: m8-fixes, Property 3: ArcGIS coded-value codes are captured and sorted when published
describe('Property 3: ArcGIS coded-value codes are captured and sorted when published', () => {
  // **Validates: Requirements 1.3**
  it('returns the codes of a coded-value domain as sorted strings', async () => {
    await fc.assert(
      fc.asyncProperty(codedValues, async (values) => {
        const out = await read([
          {
            name: 'MATERIAL',
            type: 'esriFieldTypeString',
            domain: { type: 'codedValue', name: 'd', codedValues: values.map((code) => ({ name: 'label', code })) },
          },
        ]);
        expect(out.kind).toBe('fields');
        if (out.kind !== 'fields') return;
        const expected = values.map(String).sort(byCodePoint);
        expect(out.fields).toEqual([{ name: 'MATERIAL', type: 'esriFieldTypeString', codes: expected }]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns the same codes whatever order the server lists them in', async () => {
    const forward = await read([
      {
        name: 'M',
        type: 'esriFieldTypeString',
        domain: { type: 'codedValue', codedValues: [{ code: 'B' }, { code: 'A' }, { code: 10 }, { code: 9 }] },
      },
    ]);
    const backward = await read([
      {
        name: 'M',
        type: 'esriFieldTypeString',
        domain: { type: 'codedValue', codedValues: [{ code: 9 }, { code: 10 }, { code: 'A' }, { code: 'B' }] },
      },
    ]);
    expect(forward).toEqual(backward);
    expect(forward).toEqual({
      kind: 'fields',
      fields: [{ name: 'M', type: 'esriFieldTypeString', codes: ['10', '9', 'A', 'B'] }],
    });
  });

  it('gives no codes for a range domain, a null domain or no domain', async () => {
    const out = await read([
      { name: 'A', type: 'esriFieldTypeInteger', domain: { type: 'range', range: [0, 9] } },
      { name: 'B', type: 'esriFieldTypeString', domain: null },
      { name: 'C', type: 'esriFieldTypeString' },
    ]);
    expect(out.kind).toBe('fields');
    if (out.kind !== 'fields') return;
    expect(out.fields).toHaveLength(3);
    for (const f of out.fields) expect((f as { codes?: unknown }).codes).toBeUndefined();
  });
});
