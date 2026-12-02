// Covers checkSample only. It does not cover the lookup sample (sample.test.ts), the web route that calls
// checkSample, or the 120 character cut for sides with several parts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHECK_COUNT, checkSample } from '../src/sample.js';
import type { CheckResult } from '../src/sample.js';
import { specFor } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { fieldListBody, liveSpec } from './helpers/fieldListStub.js';

function fixture(city: string, name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${city}/${name}`, import.meta.url)), 'utf8'));
}

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });

// Takes the last five positions, so the five draws are distinct and every one is read.
const lastFive: Deps['randomInt'] = (max) => max - 1;

const philadelphia = liveSpec(specFor('philadelphia') as SourceSpec);
const nys = liveSpec(specFor('nys') as SourceSpec);

// Philadelphia is ArcGIS: a count call, then one row per call by offset. The five recorded features have
// no gaps, so each call gets the next one. `edit` changes a copy of the features in memory only.
function arcgisWorld(options: { edit?: (attributes: Record<string, unknown>[]) => void; failAtRow?: number } = {}) {
  const features: { attributes: Record<string, unknown> }[] = fixture('philadelphia', 'feed-candidates.json').features;
  const attributes = features.map((f) => ({ ...f.attributes }));
  options.edit?.(attributes);
  const outFields: string[][] = [];
  let rowCalls = 0;
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.searchParams.get('returnCountOnly') === 'true') return json(fixture('philadelphia', 'feed-count.json'));
    if (!url.searchParams.has('resultOffset')) {
      return json({ ...fixture('philadelphia', 'layer.json'), ...fieldListBody(philadelphia) });
    }
    outFields.push((url.searchParams.get('outFields') ?? '').split(','));
    const at = rowCalls;
    rowCalls += 1;
    if (at === options.failAtRow) return new Response('{}', { status: 500 });
    return json({ features: [{ attributes: attributes[at] }] });
  }) as typeof fetch;
  return { deps: { fetch: fetchStub, randomInt: lastFive } as Deps, outFields };
}

// NYS is Socrata: a count call, then per row an id call and a row-by-id call. `ids` is what the id calls return.
function socrataWorld(ids: string[]) {
  const [recorded] = fixture('nys', 'feed-candidates.json') as Record<string, unknown>[];
  const selects: string[] = [];
  let idCalls = 0;
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname.startsWith('/api/views/')) return json({ ...fixture('nys', 'layer.json'), ...fieldListBody(nys) });
    const select = url.searchParams.get('$select') ?? '';
    if (select.startsWith('count(')) return json(fixture('nys', 'feed-count.json'));
    selects.push(select);
    if (select === ':id') {
      const id = ids[idCalls];
      idCalls += 1;
      return json([{ ':id': id }]);
    }
    const asked = /^:id = '(.*)'$/.exec(url.searchParams.get('$where') ?? '')?.[1];
    return json([{ ...recorded, ':id': asked }]);
  }) as typeof fetch;
  return { deps: { fetch: fetchStub, randomInt: lastFive } as Deps, selects };
}

const GOOD_IDS = [0, 1, 2, 3, 4, 5].map((n) => `row-rrdr~wgdm-7tu${n}`);

function answered(result: CheckResult | { state: string }): CheckResult {
  expect('rows' in result).toBe(true);
  return result as CheckResult;
}

describe('checkSample', () => {
  it('reads exactly 5 rows and returns only the documented keys', async () => {
    expect(CHECK_COUNT).toBe(5);
    const world = arcgisWorld();
    const result = answered(await checkSample(philadelphia, world.deps));

    expect(Object.keys(result).sort()).toEqual(['asOf', 'rows', 'source']);
    expect(result.source).toBe('philadelphia');
    expect(result.asOf).toEqual({ date: new Date(1794631735155).toISOString().slice(0, 10), basis: 'layer last edited' });
    expect(result.rows).toHaveLength(5);
    expect(world.outFields).toHaveLength(5);

    const fed = fixture('philadelphia', 'feed-candidates.json').features.map((f: any) => String(f.attributes.OBJECTID));
    expect(result.rows.map((r) => r.rowId)).toEqual(fed);
    for (const row of result.rows) {
      expect(Object.keys(row).sort()).toEqual(['class', 'parts', 'rowId']);
      expect(Object.keys(row.parts).sort()).toEqual(['homeSide', 'utilitySide', 'wholeLine']);
      for (const part of Object.values(row.parts)) expect(Object.keys(part).sort()).toEqual(['class', 'raw']);
      expect(row.class).toBe('non-lead');
      expect(row.parts.wholeLine).toEqual({ raw: 'Non-Lead', class: 'non-lead' });
    }
  });

  it('asks for the classifier fields and the row id, and no address field', async () => {
    const world = arcgisWorld();
    await checkSample(philadelphia, world.deps);

    for (const asked of world.outFields) {
      expect([...asked].sort()).toEqual(['CurbToMeter_Material', 'MainToCurb_Material', 'OBJECTID', 'SLClass']);
      expect(asked).not.toContain('FullAddr');
      expect(asked).not.toContain('City');
    }

    const socrata = socrataWorld(GOOD_IDS);
    await checkSample(nys, socrata.deps);
    const rowSelects = socrata.selects.filter((s) => s !== ':id');
    expect(rowSelects).toHaveLength(5);
    for (const select of rowSelects) {
      expect(select.split(',').sort()).toEqual([':id', 'current_public_side_sl', 'customer_sl_material', 'sl_category']);
    }
  });

  it('cuts a raw value at 120 characters and replaces control characters', async () => {
    const world = arcgisWorld({
      edit: (rows) => {
        rows[0]!.SLClass = `Lead${'x'.repeat(200)}`;
        rows[1]!.SLClass = `Non\u0007-Lead`;
      },
    });
    const result = answered(await checkSample(philadelphia, world.deps));

    expect(Array.from(result.rows[0]!.parts.wholeLine!.raw)).toHaveLength(120);
    expect(result.rows[0]!.parts.wholeLine!.raw.startsWith('Leadxxx')).toBe(true);
    expect(result.rows[1]!.parts.wholeLine!.raw).toBe('Non -Lead');
  });

  it('drops a row whose id fails the id rule and keeps the others', async () => {
    const ids = [...GOOD_IDS];
    ids[2] = "row-bad'; drop";
    const world = socrataWorld(ids);
    const result = answered(await checkSample(nys, world.deps));

    expect(result.rows.map((r) => r.rowId)).toEqual([GOOD_IDS[0], GOOD_IDS[1], GOOD_IDS[3], GOOD_IDS[4]]);
    expect(world.selects.join('|')).not.toContain('drop');
  });

  it('gives a non-answer with no class when a row read fails', async () => {
    const world = arcgisWorld({ failAtRow: 3 });
    const result = await checkSample(philadelphia, world.deps);
    expect(result).toEqual({ state: 'source-unavailable' });
  });

  it('gives a non-answer when the count read fails or the transport throws', async () => {
    const serverError = (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch;
    expect(await checkSample(philadelphia, { fetch: serverError, randomInt: lastFive })).toEqual({
      state: 'source-unavailable',
    });
    const down = (async () => {
      throw new TypeError('network down');
    }) as unknown as typeof fetch;
    expect(await checkSample(philadelphia, { fetch: down, randomInt: lastFive })).toEqual({
      state: 'source-unavailable',
    });
  });
});
