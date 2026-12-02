// Does not cover: checkSample (sample.sourceChanged.test.ts), a failed field-list read
// (route.fieldListFailure.property.test.ts), or how the combiner treats the state.
// Feature: m8-fixes, Property 6: A fingerprint mismatch gives source-changed with no class
// Validates: Requirements 1.9, 1.10, 1.15
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldFingerprint, fingerprintFields, queryFieldList } from '../src/feed.js';
import { lookupAtMatch } from '../src/route.js';
import { specFor } from '../src/specs.js';
import type { Deps, GeocoderMatch, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const philadelphia = specFor('philadelphia') as SourceSpec;

const layer: any = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/philadelphia/layer.json', import.meta.url)), 'utf8'));

const match: GeocoderMatch = {
  matchedAddress: '1400 JOHN F KENNEDY BLVD, PHILADELPHIA, PA, 19107',
  addressComponents: { zip: '19107', streetName: 'JOHN F KENNEDY', preType: '', city: 'PHILADELPHIA', preDirection: '', preQualifier: '' },
  geo: { stateFips: '42', countyGeoid: '42101', placeGeoid: '4260000' },
  point: { lon: -75.16341, lat: 39.95331 },
};

// A fresh clock 20 minutes after the last, so the field-list cache never carries over between worlds.
let tick = Date.UTC(2032, 0, 1);
function clock(): () => Date {
  tick += 20 * 60_000;
  const at = tick;
  return () => new Date(at);
}

type Mutation = 'rename' | 'retype' | 'recode';
const mutation: fc.Arbitrary<Mutation> = fc.constantFrom('rename', 'retype', 'recode');
const materialField = fc.constantFrom('SLClass', 'MainToCurb_Material', 'CurbToMeter_Material');

// The baseline gives the chosen field a coded-value domain, so a changed code is a real change to a field the Spec reads.
function baselineBody(field: string): any {
  const body = structuredClone(layer);
  for (const f of body.fields) {
    if (f.name === field) {
      f.domain = { type: 'codedValue', name: 'material', codedValues: [{ name: 'Lead', code: 'L' }, { name: 'Non-Lead', code: 'N' }] };
    }
  }
  return body;
}

function liveBody(field: string, how: Mutation): any {
  const body = baselineBody(field);
  for (const f of body.fields) {
    if (f.name !== field) continue;
    if (how === 'rename') f.name = `${field}_renamed`;
    if (how === 'retype') f.type = 'esriFieldTypeInteger';
    if (how === 'recode') f.domain.codedValues[1].code = 'X';
  }
  return body;
}

function serving(body: unknown) {
  const dataCalls: string[] = [];
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname.endsWith('/query')) {
      dataCalls.push(url.search);
      return new Response(JSON.stringify({ features: [] }), { status: 200 });
    }
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  const deps: Deps = { fetch: fetchStub, now: clock() };
  return { deps, dataCalls };
}

// The hash the Owner would paste: the live list of the baseline, cut to the fields the Spec reads.
async function hashOf(spec: SourceSpec, body: unknown): Promise<string> {
  const read = await queryFieldList(spec, serving(body).deps);
  if (read.kind !== 'fields') throw new Error('baseline did not read');
  const names = new Set<string>(fingerprintFields(spec));
  return fieldFingerprint(read.fields.filter((f) => names.has(f.name)));
}

describe('Property 6: a fingerprint mismatch gives source-changed with no class', () => {
  it('lookupAtMatch ends in source-changed for a renamed field, a changed type or a changed coded value', async () => {
    await fc.assert(
      fc.asyncProperty(materialField, mutation, async (field, how) => {
        const spec: SourceSpec = { ...philadelphia, fieldsHash: await hashOf(philadelphia, baselineBody(field)) };
        const w = serving(liveBody(field, how));
        const out = await lookupAtMatch(spec, match, w.deps);
        expect(out).toEqual({ state: 'source-changed' });
        expect('class' in out || 'base' in out).toBe(false);
        expect(w.dataCalls).toEqual([]);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('does not stop when the live fields equal the baseline', async () => {
    const spec: SourceSpec = { ...philadelphia, fieldsHash: await hashOf(philadelphia, baselineBody('SLClass')) };
    const w = serving(baselineBody('SLClass'));
    const out = await lookupAtMatch(spec, match, w.deps);
    expect(out.state).not.toBe('source-changed');
    expect(w.dataCalls.length).toBeGreaterThan(0);
  });

  it('is not changed by a new column the Spec does not read', async () => {
    const spec: SourceSpec = { ...philadelphia, fieldsHash: await hashOf(philadelphia, baselineBody('SLClass')) };
    const body = baselineBody('SLClass');
    body.fields.push({ name: 'Unrelated_Note', type: 'esriFieldTypeString' });
    const w = serving(body);
    const out = await lookupAtMatch(spec, match, w.deps);
    expect(out.state).not.toBe('source-changed');
  });
});
