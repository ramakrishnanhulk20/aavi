// Covers checkSample for a side made only of raise-only parts. It does not cover the source-changed check
// (sample.sourceChanged.test.ts), the 120 character cut or the web route body.
// Validates: Requirements 4.1, 4.3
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

let tick = Date.UTC(2034, 0, 1);
function clock(): () => Date {
  tick += 20 * 60_000;
  const at = tick;
  return () => new Date(at);
}

function world() {
  const features: { attributes: Record<string, unknown> }[] = fixture('feed-candidates.json').features;
  let rowCalls = 0;
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!url.pathname.endsWith('/query')) return new Response(JSON.stringify(fixture('layer.json')), { status: 200 });
    if (url.searchParams.get('returnCountOnly') === 'true') return new Response(JSON.stringify(fixture('feed-count.json')), { status: 200 });
    const at = rowCalls;
    rowCalls += 1;
    return new Response(JSON.stringify({ features: [{ attributes: features[at]?.attributes }] }), { status: 200 });
  }) as typeof fetch;
  return { fetch: fetchStub, now: clock(), randomInt: (max: number) => max - 1 } as Deps;
}

async function specWithLiveHash(): Promise<SourceSpec> {
  const read = await queryFieldList(philadelphia, world());
  if (read.kind !== 'fields') throw new Error('baseline did not read');
  const names = new Set<string>(fingerprintFields(philadelphia));
  return { ...philadelphia, fieldsHash: fieldFingerprint(read.fields.filter((f) => names.has(f.name))) };
}

describe('checkSample with raise-only sides', () => {
  it('gives each side a null class and the first raw value', async () => {
    const spec = await specWithLiveHash();
    const out = await checkSample(spec, world());
    if (!('rows' in out)) throw new Error(`expected rows, got ${out.state}`);

    const recorded: { attributes: Record<string, unknown> }[] = fixture('feed-candidates.json').features;
    expect(out.rows).toHaveLength(5);
    for (const row of out.rows) {
      const source = recorded.find((f) => String(f.attributes.OBJECTID) === row.rowId)!.attributes;
      expect(row.parts.utilitySide).toEqual({ raw: String(source.MainToCurb_Material), class: null });
      expect(row.parts.homeSide).toEqual({ raw: String(source.CurbToMeter_Material), class: null });
      expect(row.parts.wholeLine?.class).toBe('non-lead');
      expect(row.class).toBe('non-lead');
    }
  });
});
