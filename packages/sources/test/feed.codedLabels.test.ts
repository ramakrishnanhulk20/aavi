// Covers a code keeping its number while its label moves, for a Dallas-shaped and a St. Louis-shaped ArcGIS spec.
// It runs the real field-list read and checkFields against scripted replies. It does not cover other dialects,
// the property forms (feed.codedLabel.property.test.ts) or any live city server.
import { describe, expect, it } from 'vitest';
import { fieldFingerprint, queryFieldList, specFingerprint, type FieldInfo } from '../src/feed.js';
import { checkFields } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { fieldListBody, freshClock, liveNames } from './helpers/fieldListStub.js';

const CODED_FIELD = 'utilstatus';
const LABELS = ['Unknown', 'Lead', 'Non-Lead', 'Galvanized Requiring Replacement'];

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

// The stub field list with a published coded-value domain on one field. Codes 0 to 3 keep their numbers.
function bodyWith(spec: SourceSpec, labels: readonly string[]): unknown {
  const body = fieldListBody(spec) as { fields: Array<Record<string, unknown>> };
  return {
    fields: body.fields.map((f) =>
      f.name === CODED_FIELD
        ? {
            ...f,
            domain: {
              type: 'codedValue',
              name: 'status',
              codedValues: labels.map((name, code) => ({ name, code })),
            },
          }
        : f,
    ),
  };
}

function swapped(): string[] {
  const out = [...LABELS];
  [out[1], out[2]] = [out[2] as string, out[1] as string];
  return out;
}

function depsFor(spec: SourceSpec, labels: readonly string[]): Deps {
  const fake = createFakeFetch(() => ({ json: bodyWith(spec, labels) }));
  return { now: freshClock(), fetch: fake.fetch };
}

async function liveList(spec: SourceSpec, labels: readonly string[]): Promise<FieldInfo[]> {
  const out = await queryFieldList(spec, depsFor(spec, labels));
  if (out.kind !== 'fields') throw new Error('test setup: the scripted list was refused');
  return out.fields;
}

describe.each([['dallas'], ['stlouis']])('%s: two labels swap and the codes stay', (key) => {
  const spec = specOf(key);

  it('covers the coded field', () => {
    expect(liveNames(spec)).toContain(CODED_FIELD);
  });

  it('keeps each code with its label when the list is read', async () => {
    const field = (await liveList(spec, LABELS)).find((f) => f.name === CODED_FIELD);
    expect(field?.codes).toEqual(LABELS.map((label, code) => ({ code: String(code), label })));
  });

  it('gives a different fingerprint', async () => {
    const before = specFingerprint(spec, await liveList(spec, LABELS));
    const after = specFingerprint(spec, await liveList(spec, swapped()));
    expect(before).not.toBe('fields-missing');
    expect(after).not.toBe('fields-missing');
    expect(after).not.toBe(before);
  });

  it('checkFields gives ok for the same labels and source-changed for the swap', async () => {
    const hash = specFingerprint(spec, await liveList(spec, LABELS));
    const stored: SourceSpec = { ...spec, fieldsHash: hash };
    expect(await checkFields(stored, depsFor(spec, LABELS))).toBe('ok');
    expect(await checkFields(stored, depsFor(spec, swapped()))).toBe('source-changed');
  });
});

describe('a coded value with no label', () => {
  it('reads as an empty label, and differs from a label that is a space', async () => {
    const spec = specOf('dallas');
    const fake = createFakeFetch(() => ({
      json: {
        fields: [
          {
            name: 'A',
            type: 'esriFieldTypeInteger',
            domain: { type: 'codedValue', codedValues: [{ code: 0 }, { name: 'Lead', code: 1 }] },
          },
        ],
      },
    }));
    const out = await queryFieldList(spec, { fetch: fake.fetch });
    expect(out).toEqual({
      kind: 'fields',
      fields: [
        {
          name: 'A',
          type: 'esriFieldTypeInteger',
          codes: [
            { code: '0', label: '' },
            { code: '1', label: 'Lead' },
          ],
        },
      ],
    });
    const field = (name: string): FieldInfo[] => [
      { name: 'A', type: 'esriFieldTypeInteger', codes: [{ code: '0', label: name }] } as unknown as FieldInfo,
    ];
    expect(fieldFingerprint(field(''))).not.toBe(fieldFingerprint(field(' ')));
  });
});

describe('the same codes and labels in any entry order', () => {
  it('give the same fingerprint', () => {
    const codes = LABELS.map((label, code) => ({ code: String(code), label }));
    const a = [
      { name: 'b', type: 't', codes },
      { name: 'a', type: 't' },
    ] as unknown as FieldInfo[];
    const b = [
      { name: 'a', type: 't' },
      { name: 'b', type: 't', codes: [...codes].reverse() },
    ] as unknown as FieldInfo[];
    expect(fieldFingerprint(a)).toBe(fieldFingerprint(b));
  });
});
