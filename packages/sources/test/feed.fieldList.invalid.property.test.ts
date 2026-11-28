// Covers queryFieldList turning any malformed metadata reply into bad-shape, for all three dialects.
// Does not cover duplicate names, the size cap, failed reads, the sort order or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

interface Shape {
  spec: SourceSpec;
  entry: (name: unknown, type: unknown) => Record<string, unknown>;
  reply: (list: unknown) => { json: unknown };
  withoutList: unknown[];
}

const shapes: Record<string, Shape> = {
  arcgis: {
    spec: specOf('detroit'),
    entry: (name, type) => ({ name, type }),
    reply: (fields) => ({ json: { fields } }),
    withoutList: [{}, { name: 'layer' }, { error: { code: 400 } }],
  },
  socrata: {
    spec: specOf('nys'),
    entry: (name, type) => ({ fieldName: name, dataTypeName: type }),
    reply: (columns) => ({ json: { columns } }),
    withoutList: [{}, { name: 'view' }, { error: true }],
  },
  ckan: {
    spec: specOf('pittsburgh'),
    entry: (name, type) => ({ id: name, type }),
    reply: (fields) => ({ json: { success: true, result: { fields } } }),
    withoutList: [
      { success: true },
      { success: true, result: {} },
      { success: true, result: null },
      { success: true, result: 'text' },
    ],
  },
};

const BAD_SHAPE = { kind: 'failed', reason: 'bad-shape' };

const dialect = fc.constantFrom('arcgis', 'socrata', 'ckan');
const goodEntries = fc.integer({ min: 0, max: 6 }).chain((n) =>
  fc.array(fc.string({ minLength: 1, maxLength: 8 }), { minLength: n, maxLength: n }).map((tails) =>
    tails.map((tail, i) => ({ name: `f${i}_${tail}`, type: 'text' })),
  ),
);
const notAList = fc.oneof(
  fc.constant(null),
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.integer(), { maxKeys: 3 }),
);
const notAnObject = fc.oneof(fc.constant(null), fc.string(), fc.integer(), fc.boolean());
const notText = fc.oneof(
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string({ maxLength: 4 }), { maxLength: 2 }),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.integer(), { maxKeys: 2 }),
);

// Puts one bad entry at a random place among good ones.
function withBadEntry(good: Array<{ name: string; type: string }>, shape: Shape, bad: unknown, at: number): unknown[] {
  const list: unknown[] = good.map((g) => shape.entry(g.name, g.type));
  list.splice(at % (list.length + 1), 0, bad);
  return list;
}

async function run(shape: Shape, reply: { json: unknown }): Promise<unknown> {
  const fake = createFakeFetch(() => reply);
  return queryFieldList(shape.spec, { fetch: fake.fetch });
}

describe('Property 32: an invalid reply never produces a fields outcome', () => {
  it('a reply with no field list gives bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(dialect, fc.nat(), async (key, pick) => {
        const shape = shapes[key]!;
        const json = shape.withoutList[pick % shape.withoutList.length];
        expect(await run(shape, { json })).toEqual(BAD_SHAPE);
      }),
    );
  });

  it('a field list that is not an array gives bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(dialect, notAList, async (key, value) => {
        const shape = shapes[key]!;
        expect(await run(shape, shape.reply(value))).toEqual(BAD_SHAPE);
      }),
    );
  });

  it('an entry that is not an object gives bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(dialect, goodEntries, notAnObject, fc.nat(), async (key, good, bad, at) => {
        const shape = shapes[key]!;
        expect(await run(shape, shape.reply(withBadEntry(good, shape, bad, at)))).toEqual(BAD_SHAPE);
      }),
    );
  });

  it('an entry with no text name gives bad-shape', async () => {
    const badName = fc.oneof(fc.constant(undefined), notText);
    await fc.assert(
      fc.asyncProperty(dialect, goodEntries, badName, fc.nat(), async (key, good, name, at) => {
        const shape = shapes[key]!;
        const bad = shape.entry(name, 'text');
        if (name === undefined) {
          for (const k of Object.keys(bad)) if (bad[k] === undefined) delete bad[k];
        }
        expect(await run(shape, shape.reply(withBadEntry(good, shape, bad, at)))).toEqual(BAD_SHAPE);
      }),
    );
  });

  it('an entry with a non-text type gives bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(dialect, goodEntries, notText, fc.nat(), async (key, good, type, at) => {
        const shape = shapes[key]!;
        const bad = shape.entry('bad_one', type);
        expect(await run(shape, shape.reply(withBadEntry(good, shape, bad, at)))).toEqual(BAD_SHAPE);
      }),
    );
  });

  it('an entry whose type is missing gives bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(dialect, goodEntries, fc.nat(), async (key, good, at) => {
        const shape = shapes[key]!;
        const bad = shape.entry('bad_one', undefined);
        for (const k of Object.keys(bad)) if (bad[k] === undefined) delete bad[k];
        expect(await run(shape, shape.reply(withBadEntry(good, shape, bad, at)))).toEqual(BAD_SHAPE);
      }),
    );
  });
});
