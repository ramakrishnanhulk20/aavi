// Covers checkSample only. It does not cover lookupAtMatch (route.sourceChanged.property.test.ts), a failed
// field-list read (route.fieldListFailure.property.test.ts) or the web route that calls checkSample.
// Validates: Requirements 1.9, 1.10, 1.15
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fieldFingerprint, fingerprintFields, queryFieldList } from '../src/feed.js';
import { checkSample } from '../src/sample.js';
import { specFor } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/philadelphia/${name}`, import.meta.url)), 'utf8'));
}

const philadelphia = specFor('philadelphia') as SourceSpec;

// A fresh clock 20 minutes after the last, so the field-list cache never carries over between worlds.
let tick = Date.UTC(2033, 0, 1);
function clock(): () => Date {
  tick += 20 * 60_000;
  const at = tick;
  return () => new Date(at);
}

type Mutation = 'rename' | 'retype' | 'recode';

function baselineBody(): any {
  const body = structuredClone(fixture('layer.json'));
  for (const f of body.fields) {
    if (f.name === 'SLClass') {
      f.domain = { type: 'codedValue', name: 'material', codedValues: [{ name: 'Lead', code: 'L' }, { name: 'Non-Lead', code: 'N' }] };
    }
  }
  return body;
}

function liveBody(how: Mutation): any {
  const body = baselineBody();
  for (const f of body.fields) {
    if (f.name !== 'SLClass') continue;
    if (how === 'rename') f.name = 'SLClass_renamed';
    if (how === 'retype') f.type = 'esriFieldTypeInteger';
    if (how === 'recode') f.domain.codedValues[1].code = 'X';
  }
  return body;
}

function world(layerBody: unknown) {
  const features: { attributes: Record<string, unknown> }[] = fixture('feed-candidates.json').features;
  const dataCalls: string[] = [];
  let rowCalls = 0;
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!url.pathname.endsWith('/query')) return new Response(JSON.stringify(layerBody), { status: 200 });
    dataCalls.push(url.search);
    if (url.searchParams.get('returnCountOnly') === 'true') return new Response(JSON.stringify(fixture('feed-count.json')), { status: 200 });
    const at = rowCalls;
    rowCalls += 1;
    return new Response(JSON.stringify({ features: [{ attributes: features[at]?.attributes }] }), { status: 200 });
  }) as typeof fetch;
  const deps: Deps = { fetch: fetchStub, now: clock(), randomInt: (max) => max - 1 };
  return { deps, dataCalls };
}

async function hashOf(body: unknown): Promise<string> {
  const read = await queryFieldList(philadelphia, world(body).deps);
  if (read.kind !== 'fields') throw new Error('baseline did not read');
  const names = new Set<string>(fingerprintFields(philadelphia));
  return fieldFingerprint(read.fields.filter((f) => names.has(f.name)));
}

describe('checkSample and a changed source', () => {
  for (const how of ['rename', 'retype', 'recode'] as const) {
    it(`gives source-changed and no class after a ${how} of a material field`, async () => {
      const spec: SourceSpec = { ...philadelphia, fieldsHash: await hashOf(baselineBody()) };
      const w = world(liveBody(how));
      const out = await checkSample(spec, w.deps);
      expect(out).toEqual({ state: 'source-changed' });
      expect(w.dataCalls).toEqual([]);
    });
  }

  it('reads the rows when the live fields equal the baseline', async () => {
    const spec: SourceSpec = { ...philadelphia, fieldsHash: await hashOf(baselineBody()) };
    const out = await checkSample(spec, world(baselineBody()).deps);
    expect('rows' in out).toBe(true);
  });
});
